import { sql } from 'drizzle-orm';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type pg from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import {
  applySchemaMigrations,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
  type AppDatabase,
} from '../../apps/api/src/db/index.js';
import { SlidingWindowRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';
import {
  LocalDiskStorageAdapter,
  MediaStorageService,
} from '../../apps/api/src/services/storage.service.js';

function extractCookieToken(setCookieHeader: string | null): string {
  if (!setCookieHeader) {
    throw new Error('Missing Set-Cookie header');
  }
  const match = setCookieHeader.match(/mobcomm_session=([^;]+)/);
  if (!match?.[1]) {
    throw new Error(`Invalid Set-Cookie header: ${setCookieHeader}`);
  }
  return match[1];
}

describe('M2 — Keuangan, Kas Asisten & Approval Workflow E2E (Real PostgreSQL)', () => {
  const testDbUrl =
    process.env.TEST_DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_test';

  let pool: pg.Pool;
  let db: AppDatabase;
  let tempUploadDir: string;
  let rateLimiter: SlidingWindowRateLimiter;
  let mediaService: MediaStorageService;

  beforeAll(async () => {
    const client = createDatabaseClient(testDbUrl);
    pool = client.pool;
    db = client.db;
    await applySchemaMigrations(db);
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mobcomm-m2-uploads-'));
    mediaService = new MediaStorageService(
      new LocalDiskStorageAdapter(tempUploadDir)
    );
  });

  beforeEach(async () => {
    await db.execute(sql`
      TRUNCATE TABLE
        assistant_dues_payments,
        finance_dues_periods,
        finance_transactions,
        password_reset_requests,
        sessions,
        assistants,
        jabatan_permissions,
        proker_role_permissions,
        jabatan_positions,
        lab_divisions,
        audit_logs
      RESTART IDENTITY CASCADE;
    `);
    await seedDefaultRbacAndUsers(db);
    await applySchemaMigrations(db);
    rateLimiter = new SlidingWindowRateLimiter(10, 60_000);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
  });

  async function loginCookie(
    app: ReturnType<typeof createApp>,
    nim: string,
    password: string
  ): Promise<string> {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nim, password }),
    });
    expect(res.status).toBe(200);
    return `mobcomm_session=${extractCookieToken(res.headers.get('set-cookie'))}`;
  }

  it('Scenario 1: Pengaju (kas.pengajuan) creates Kas Asisten request with .webp proof -> status Pending -> summary balance remains 0 until approved', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Dimas (1101210105, Kepala Divisi) has kas.pengajuan = ALLOWED
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    // Nabila (1101210088, Bendahara Lab) has kas.asisten = CRUD
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Upload proof image as .webp
    const receiptPng = await sharp({
      create: {
        width: 400,
        height: 600,
        channels: 3,
        background: { r: 240, g: 245, b: 250 },
      },
    })
      .png()
      .toBuffer();

    const uploadRes = await app.request('/api/media/upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        dataBase64: receiptPng.toString('base64'),
        folder: 'finance-proofs',
      }),
    });
    expect(uploadRes.status).toBe(201);
    const { media } = (await uploadRes.json()) as {
      media: { publicUrl: string; mimeType: string };
    };
    expect(media.mimeType).toBe('image/webp');

    // Dimas creates a Kas Asisten finance request
    const createReqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Iuran Kas Dimas 3 Bulan',
        amount: 45000,
        description: 'Setoran iuran kas 3 bulan',
        proof_url: media.publicUrl,
      }),
    });
    expect(createReqRes.status).toBe(201);
    const createdTx = (
      (await createReqRes.json()) as {
        transaction: {
          id: string;
          status: string;
          type: string;
          category: string;
          proof_url: string;
        };
      }
    ).transaction;

    expect(createdTx.status).toBe('Pending');
    expect(createdTx.type).toBe('IN');
    expect(createdTx.category).toBe('Kas Asisten');
    expect(createdTx.proof_url).toBe(media.publicUrl);

    // Check summary via Bendahara: balance and kas_asisten_collected must still be 0 because status is Pending!
    const summaryRes = await app.request('/api/finance/summary', {
      headers: { Cookie: bendaharaCookie },
    });
    expect(summaryRes.status).toBe(200);
    const summaryJson = (await summaryRes.json()) as {
      summary: {
        total_balance: number;
        total_income: number;
        kas_asisten_collected: number;
        pending_count: number;
      };
      cashflow_series: unknown[];
    };
    expect(summaryJson.summary.total_balance).toBe(0);
    expect(summaryJson.summary.total_income).toBe(0);
    expect(summaryJson.summary.kas_asisten_collected).toBe(0);
    expect(summaryJson.summary.pending_count).toBe(1);
    expect(summaryJson.cashflow_series).toHaveLength(0);
  });

  it('Scenario 2: Negative RBAC (403 Forbidden) when user without kas.asisten = CRUD tries to view /keuangan or approve/reject transactions', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    // Dimas (Kepala Divisi) has kas.asisten = HIDDEN
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');

    const createReqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        category: 'Pengeluaran Lab',
        source_or_target: 'Pembelian Kabel LAN Cat6',
        amount: 150000,
      }),
    });
    expect(createReqRes.status).toBe(201);
    const txId = (
      (await createReqRes.json()) as { transaction: { id: string } }
    ).transaction.id;

    // Dimas tries to access /api/finance/summary or /api/finance/transactions -> 403 Forbidden
    const summaryForbidden = await app.request('/api/finance/summary', {
      headers: { Cookie: dimasCookie },
    });
    expect(summaryForbidden.status).toBe(403);

    const txListForbidden = await app.request('/api/finance/transactions', {
      headers: { Cookie: dimasCookie },
    });
    expect(txListForbidden.status).toBe(403);

    // Dimas tries to approve his own request -> 403 Forbidden
    const approveForbidden = await app.request(
      `/api/finance/transactions/${txId}/approve`,
      {
        method: 'POST',
        headers: { Cookie: dimasCookie },
      }
    );
    expect(approveForbidden.status).toBe(403);

    // Dimas tries to record direct cash (15R) -> 403 Forbidden
    const directForbidden = await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        type: 'IN',
        category: 'Kas Asisten',
        source_or_target: 'Catat Kas Ilegal',
        amount: 500000,
      }),
    });
    expect(directForbidden.status).toBe(403);
  });

  it('Scenario 3: Bendahara approves -> balance & cashflow chart update; Reject without note returns 400; finalized transaction rejects re-approval/rejection with 409 Conflict', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Create 1 income request (Kas Asisten 150.000 = 10 months) and 1 expense request (Pengeluaran Proker 60.000)
    const req1Res = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        category: 'Kas Asisten',
        source_or_target: 'Iuran Kas Asisten 10 Bulan',
        amount: 150000,
      }),
    });
    const tx1Id = ((await req1Res.json()) as { transaction: { id: string } })
      .transaction.id;

    const req2Res = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        category: 'Pengeluaran Proker',
        proker_id: '00000000-0000-4000-8000-000000000001',
        source_or_target: 'Sewa Sound System Seminar',
        amount: 60000,
      }),
    });
    const tx2Id = ((await req2Res.json()) as { transaction: { id: string } })
      .transaction.id;

    // Bendahara approves tx1
    const approve1Res = await app.request(
      `/api/finance/transactions/${tx1Id}/approve`,
      {
        method: 'POST',
        headers: { Cookie: bendaharaCookie },
      }
    );
    expect(approve1Res.status).toBe(200);

    // Attempting to approve or reject tx1 again returns 409 Conflict
    const reApprove1 = await app.request(
      `/api/finance/transactions/${tx1Id}/approve`,
      {
        method: 'POST',
        headers: { Cookie: bendaharaCookie },
      }
    );
    expect(reApprove1.status).toBe(409);

    const rejectFinalized = await app.request(
      `/api/finance/transactions/${tx1Id}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bendaharaCookie,
        },
        body: JSON.stringify({ rejection_note: 'Coba tolak yang sudah final' }),
      }
    );
    expect(rejectFinalized.status).toBe(409);

    // Rejecting tx2 without rejection_note returns 400 Bad Request
    const rejectEmptyRes = await app.request(
      `/api/finance/transactions/${tx2Id}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bendaharaCookie,
        },
        body: JSON.stringify({ rejection_note: '' }),
      }
    );
    expect(rejectEmptyRes.status).toBe(400);

    // Rejecting tx2 with valid rejection_note succeeds (200)
    const rejectValidRes = await app.request(
      `/api/finance/transactions/${tx2Id}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bendaharaCookie,
        },
        body: JSON.stringify({
          rejection_note: 'Nota bukti pembayaran belum dilampirkan',
        }),
      }
    );
    expect(rejectValidRes.status).toBe(200);

    // Attempting to reject tx2 again returns 409 Conflict
    const reReject2 = await app.request(
      `/api/finance/transactions/${tx2Id}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bendaharaCookie,
        },
        body: JSON.stringify({ rejection_note: 'Tolak ulang' }),
      }
    );
    expect(reReject2.status).toBe(409);

    // Verify summary & cashflow chart reflect ONLY Approved tx1 (150.000)
    const summaryRes = await app.request('/api/finance/summary', {
      headers: { Cookie: bendaharaCookie },
    });
    expect(summaryRes.status).toBe(200);
    const summaryJson = (await summaryRes.json()) as {
      summary: {
        total_balance: number;
        total_income: number;
        total_expense: number;
        kas_asisten_collected: number;
        pending_count: number;
      };
      cashflow_series: Array<{ month: string; income: number; expense: number }>;
    };

    expect(summaryJson.summary.total_balance).toBe(150000);
    expect(summaryJson.summary.total_income).toBe(150000);
    expect(summaryJson.summary.total_expense).toBe(0);
    expect(summaryJson.summary.kas_asisten_collected).toBe(150000);
    expect(summaryJson.summary.pending_count).toBe(0);
    expect(summaryJson.cashflow_series).toHaveLength(1);
    expect(summaryJson.cashflow_series[0]?.income).toBe(150000);

    // Dimas resubmits rejected tx2 via 15T -> returns to Pending -> Bendahara approves -> balance becomes 90.000
    const resubmitRes = await app.request(
      `/api/finance/requests/${tx2Id}/resubmit`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: dimasCookie,
        },
        body: JSON.stringify({
          category: 'Pengeluaran Proker',
          source_or_target: 'Sewa Sound System Seminar (Revisi Nota)',
          amount: 60000,
          proof_url: '/uploads/finance-proofs/revisi.webp',
        }),
      }
    );
    expect(resubmitRes.status).toBe(200);

    const approve2Res = await app.request(
      `/api/finance/transactions/${tx2Id}/approve`,
      {
        method: 'POST',
        headers: { Cookie: bendaharaCookie },
      }
    );
    expect(approve2Res.status).toBe(200);

    const summaryAfterRes = await app.request('/api/finance/summary', {
      headers: { Cookie: bendaharaCookie },
    });
    const summaryAfter = (await summaryAfterRes.json()) as {
      summary: {
        total_balance: number;
        total_income: number;
        total_expense: number;
      };
    };
    expect(summaryAfter.summary.total_balance).toBe(90000);
    expect(summaryAfter.summary.total_income).toBe(150000);
    expect(summaryAfter.summary.total_expense).toBe(60000);
  });

  it('Scenario 4: Regression BUG-002 (GET /api/finance/requests scoped to requester & resubmit forbids non-owner with 403)', async () => {
    const app = createApp({ db, rateLimiter, mediaService });

    const koorCookie = await loginCookie(app, '1101210001', 'Password123!');
    const dimasCookie = await loginCookie(app, '1101210105', 'Password123!');
    const bendaharaCookie = await loginCookie(app, '1101210088', 'Password123!');

    // Bendahara records a direct Approved transaction
    const directRes = await app.request('/api/finance/transactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: bendaharaCookie,
      },
      body: JSON.stringify({
        type: 'IN',
        category: 'Kas Asisten',
        source_or_target: 'Catatan Langsung Bendahara',
        amount: 300000,
        status: 'Approved',
      }),
    });
    expect(directRes.status).toBe(201);

    // Koor (Adam) creates a finance request
    const koorReqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: koorCookie,
      },
      body: JSON.stringify({
        category: 'Pengeluaran Lab',
        source_or_target: 'Pengajuan Pribadi Koordinator',
        amount: 120000,
      }),
    });
    expect(koorReqRes.status).toBe(201);

    // Dimas creates his own finance request
    const dimasReqRes = await app.request('/api/finance/requests', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: dimasCookie,
      },
      body: JSON.stringify({
        category: 'Pengeluaran Lab',
        source_or_target: 'Pengajuan Pribadi Dimas',
        amount: 90000,
      }),
    });
    expect(dimasReqRes.status).toBe(201);
    const dimasTxId = (
      (await dimasReqRes.json()) as { transaction: { id: string } }
    ).transaction.id;

    // Dimas fetches GET /api/finance/requests -> MUST see ONLY Dimas's own request
    const dimasListRes = await app.request('/api/finance/requests', {
      headers: { Cookie: dimasCookie },
    });
    expect(dimasListRes.status).toBe(200);
    const dimasList = (
      (await dimasListRes.json()) as {
        requests: Array<{ id: string; source_or_target: string }>;
      }
    ).requests;
    expect(dimasList).toHaveLength(1);
    expect(dimasList[0]?.id).toBe(dimasTxId);
    expect(dimasList[0]?.source_or_target).toBe('Pengajuan Pribadi Dimas');

    // Bendahara rejects Dimas's request
    const rejectRes = await app.request(
      `/api/finance/transactions/${dimasTxId}/reject`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: bendaharaCookie,
        },
        body: JSON.stringify({ rejection_note: 'Lampirkan nota asli' }),
      }
    );
    expect(rejectRes.status).toBe(200);

    // Koor (non-owner) attempts to resubmit Dimas's rejected request -> 403 Forbidden
    const hijackedResubmit = await app.request(
      `/api/finance/requests/${dimasTxId}/resubmit`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: koorCookie,
        },
        body: JSON.stringify({
          category: 'Pengeluaran Lab',
          source_or_target: 'Hijacked Nominal',
          amount: 9999999,
        }),
      }
    );
    expect(hijackedResubmit.status).toBe(403);
  });
});
