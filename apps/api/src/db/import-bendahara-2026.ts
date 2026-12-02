import type { FinanceCategory, FinanceType } from '@mobcomm/shared';
import { eq, isNotNull, sql } from 'drizzle-orm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applySchemaMigrations,
  createDatabaseClient,
  type AppDatabase,
} from './index.js';
import {
  assistantDuesPayments,
  assistants,
  financeDuesPeriods,
  financeTransactions,
} from './schema.js';
import { generatePeriodMonths } from '../lib/finance-dues.js';

export interface MasterSheetRowInput {
  external_ref: string;
  transaction_date: string;
  source_or_target: string;
  description: string | null;
  type: FinanceType;
  category: FinanceCategory;
  amount: number;
  proof_url: string | null;
}

export interface DuesSheetRowInput {
  nim: string;
  name: string;
  months: boolean[];
}

const RAW_MASTER_ROWS: Array<{
  no: number;
  date: string;
  desc: string;
  type: FinanceType;
  amount: number;
  proof: string | null;
}> = [
  { no: 1, date: '2026-06-08', desc: 'Uang Kas', type: 'IN', amount: 60000, proof: null },
  { no: 2, date: '2026-06-09', desc: 'Uang Kas', type: 'IN', amount: 30000, proof: null },
  { no: 3, date: '2026-06-10', desc: 'Uang dari bendahara lama (Sertijab)', type: 'IN', amount: 185000, proof: 'https://drive.google.com/file/d/1lXFkih9SuUUIE4yV7gtcSNwYHHFarV6D/view?usp=sharing' },
  { no: 4, date: '2026-06-10', desc: 'Uang Kas', type: 'IN', amount: 180000, proof: null },
  { no: 5, date: '2026-06-04', desc: 'Sertijab Resmi (Tumpeng)', type: 'OUT', amount: 187500, proof: null },
  { no: 6, date: '2026-06-29', desc: 'Uang Kas Lama', type: 'IN', amount: 428684, proof: 'https://drive.google.com/file/d/1kVoPczNcmSIu8VPJOIvL0DylQgd906p5/view?usp=sharing' },
  { no: 7, date: '2026-06-06', desc: 'Uang Jaket', type: 'IN', amount: 2625000, proof: null },
  { no: 8, date: '2026-06-26', desc: 'Uang Kas', type: 'IN', amount: 150000, proof: null },
  { no: 9, date: '2026-06-08', desc: 'Uang Kas', type: 'IN', amount: 75000, proof: null },
  { no: 10, date: '2026-06-09', desc: 'DP Jaket', type: 'OUT', amount: 1330000, proof: 'https://drive.google.com/file/d/1gqRvd9RvP3i7jnCYA-jqMBtW6_49z8PE/view?usp=sharing' },
  { no: 11, date: '2026-06-30', desc: 'Uang Kas', type: 'IN', amount: 75000, proof: null },
  { no: 12, date: '2026-08-25', desc: 'Uang Jaket', type: 'IN', amount: 350000, proof: null },
  { no: 13, date: '2026-08-28', desc: 'Pelunasan Jaket', type: 'OUT', amount: 1995000, proof: 'https://drive.google.com/file/d/1gMc7hG-ocqgH8a6d3PyAXsBvNcKnPRrX/view?usp=sharing' },
  { no: 14, date: '2026-09-02', desc: 'Uang Kas', type: 'IN', amount: 555000, proof: null },
  { no: 15, date: '2026-09-03', desc: 'Uang Kas', type: 'IN', amount: 105000, proof: null },
  { no: 16, date: '2026-09-11', desc: 'Uang Kas', type: 'IN', amount: 525000, proof: null },
  { no: 17, date: '2026-09-15', desc: 'Tissue Paseo', type: 'OUT', amount: 13000, proof: null },
  { no: 18, date: '2026-09-15', desc: 'Lap', type: 'OUT', amount: 17000, proof: null },
  { no: 19, date: '2026-09-18', desc: 'Uang Kas', type: 'IN', amount: 60000, proof: null },
  { no: 20, date: '2026-09-18', desc: 'Kebutuhan IoT', type: 'OUT', amount: 23000, proof: 'https://drive.google.com/file/d/1V0htDSKAV1pkVSsLuMMIbXsoDidndY7V/view?usp=drive_link' },
  { no: 21, date: '2026-09-18', desc: 'Uang Denda (Iqbal)', type: 'IN', amount: 15000, proof: null },
  { no: 22, date: '2026-09-19', desc: 'Uang Kas', type: 'IN', amount: 15000, proof: null },
  { no: 23, date: '2026-09-21', desc: 'Dispenser Air', type: 'OUT', amount: 150000, proof: 'https://drive.google.com/file/d/1UdgBAcCTQMSITNsYWw9GBhAIAHPYSwgh/view?usp=sharing' },
  { no: 24, date: '2026-09-21', desc: 'Galon', type: 'OUT', amount: 9000, proof: 'https://drive.google.com/file/d/1CP8SguP6b2saNy9-c3GQhAWiTqbjQrfP/view?usp=sharing' },
  { no: 25, date: '2026-09-22', desc: 'Map Bening + Print', type: 'OUT', amount: 7000, proof: 'https://drive.google.com/file/d/1CP8SguP6b2saNy9-c3GQhAWiTqbjQrfP/view?usp=sharing' },
  { no: 26, date: '2026-09-22', desc: 'Canva Pro 1 Tahun', type: 'OUT', amount: 30000, proof: 'https://drive.google.com/file/d/1ox-ML2spBTOWFX3T5hwx5278UbRST8G4/view?usp=sharing' },
  { no: 27, date: '2026-09-24', desc: 'Alat Pembersih', type: 'OUT', amount: 83000, proof: 'https://drive.google.com/file/d/1omRLi-u4OTiCBO7RX6S2PO-_Gx-lQlBA/view?usp=sharing' },
  { no: 28, date: '2026-09-25', desc: 'Galon Isi Ulang + Galon', type: 'OUT', amount: 75000, proof: 'https://drive.google.com/file/d/1J3kSVBmgBElPnwli285Vfoe4UnwE3jnB/view?usp=sharing' },
  { no: 29, date: '2026-09-26', desc: 'Uang Kas', type: 'IN', amount: 30000, proof: null },
  { no: 30, date: '2026-09-26', desc: 'Bunga Wisuda', type: 'OUT', amount: 125000, proof: 'https://drive.google.com/file/d/18grhV2mM1sEHRHXRnByNiM7YL5CaX77a/view?usp=sharing' },
  { no: 31, date: '2026-09-29', desc: 'Uang Kas', type: 'IN', amount: 150000, proof: null },
  { no: 32, date: '2026-10-02', desc: 'Isi Galon', type: 'OUT', amount: 6000, proof: 'https://drive.google.com/file/d/16FYh3XwE_y4OCaidVNA_QoaerP1KZxrJ/view?usp=sharing' },
  { no: 33, date: '2026-10-02', desc: 'Tissue Jolly', type: 'OUT', amount: 18000, proof: 'https://drive.google.com/file/d/16FYh3XwE_y4OCaidVNA_QoaerP1KZxrJ/view?usp=sharing' },
  { no: 34, date: '2026-10-03', desc: 'Uang Kas', type: 'IN', amount: 30000, proof: null },
  { no: 35, date: '2026-10-03', desc: 'Uang Denda (Fathur)', type: 'IN', amount: 5000, proof: null },
  { no: 36, date: '2026-10-04', desc: 'Uang Kas', type: 'IN', amount: 60000, proof: null },
  { no: 37, date: '2026-10-09', desc: 'Uang Kas', type: 'IN', amount: 45000, proof: null },
  { no: 38, date: '2026-10-09', desc: 'Pengeluaran Open Lab', type: 'OUT', amount: 345598, proof: null },
  { no: 39, date: '2026-10-09', desc: 'Share Profit Sertifikasi BNSP', type: 'IN', amount: 600000, proof: null },
  { no: 40, date: '2026-10-11', desc: 'Uang Denda (Zahra)', type: 'IN', amount: 15000, proof: null },
  { no: 41, date: '2026-10-11', desc: 'Uang Denda (Iqbal)', type: 'IN', amount: 10000, proof: null },
  { no: 42, date: '2026-10-20', desc: 'Uang Denda (Haki)', type: 'IN', amount: 15000, proof: null },
  { no: 43, date: '2026-10-22', desc: 'Uang Kas', type: 'IN', amount: 15000, proof: null },
  { no: 44, date: '2026-10-28', desc: 'Isi Galon', type: 'OUT', amount: 10000, proof: null },
  { no: 45, date: '2026-10-31', desc: 'Uang Kas', type: 'IN', amount: 90000, proof: null },
  { no: 46, date: '2026-11-06', desc: 'Isi Galon + Tissue Momo', type: 'OUT', amount: 25000, proof: null },
  { no: 47, date: '2026-11-11', desc: 'Uang Kas', type: 'IN', amount: 285000, proof: null },
  { no: 48, date: '2026-11-24', desc: 'Isi Galon', type: 'OUT', amount: 6000, proof: null },
  { no: 49, date: '2026-11-24', desc: 'Bunga Wisuda', type: 'OUT', amount: 390000, proof: null },
  { no: 50, date: '2026-11-25', desc: 'Pengeluaran Study Group', type: 'OUT', amount: 453500, proof: null },
  { no: 51, date: '2026-11-26', desc: 'Uang Kas', type: 'IN', amount: 95000, proof: null },
  { no: 52, date: '2026-11-27', desc: 'Isi Galon', type: 'OUT', amount: 10000, proof: null },
  { no: 53, date: '2026-11-27', desc: 'Print Modul Tekran ZTE DEE', type: 'OUT', amount: 135000, proof: null },
  { no: 54, date: '2026-11-28', desc: 'Dana Instalasi Atoll (Pak Danar Alumni)', type: 'IN', amount: 100000, proof: null },
];

const PROKER_OUT_KEYWORDS = [
  'sertijab',
  'jaket',
  'open lab',
  'study group',
];

function inferCategory(type: FinanceType, desc: string): FinanceCategory {
  const lower = desc.toLowerCase();
  if (type === 'IN') {
    if (lower === 'uang kas' || lower === 'uang kas lama') {
      return 'Kas Asisten';
    }
    return 'Pemasukan';
  }
  if (PROKER_OUT_KEYWORDS.some((kw) => lower.includes(kw))) {
    return 'Pengeluaran Proker';
  }
  return 'Pengeluaran Lab';
}

export const BENDAHARA_MASTER_ROWS: MasterSheetRowInput[] = [
  ...RAW_MASTER_ROWS.map((row) => ({
    external_ref: `sheet:master:2026-2027:row:${row.no}`,
    transaction_date: row.date,
    source_or_target: row.desc,
    description: `Impor tab MASTER baris #${row.no} (CASHFLOW MOBILECOMM LAB 2026/2027)`,
    type: row.type,
    category: inferCategory(row.type, row.desc),
    amount: row.amount,
    proof_url: row.proof,
  })),
  {
    external_ref: 'sheet:master:2026-2027:cadangan',
    transaction_date: '2026-06-04',
    source_or_target: 'Cadangan',
    description: 'Cadangan',
    type: 'IN',
    category: 'Pemasukan',
    amount: 634350,
    proof_url: null,
  },
];

// 28 active assistants from UANG KAS 2026/2027 (excluding Rafif Raissa Widyanto / 101012300291)
export const BENDAHARA_DUES_ROWS: DuesSheetRowInput[] = [
  { nim: '101012400063', name: 'Adam Arfa', months: [true, true, true, true, true, true, true, true, true, true, true, true] },
  { nim: '101012300214', name: 'Ajeng Putri Zalianty', months: [true, true, true, true, true, true, true, true, true, true, false, false] },
  { nim: '101012330149', name: 'Alifia Anjelita', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012330157', name: 'Anindya Utari', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012330263', name: 'Annisa Meilia Saraswati', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012530006', name: 'Arel Nathan Fulvian', months: [true, true, true, true, true, true, true, false, false, false, false, false] },
  { nim: '101012400081', name: 'Aulya Putri Ramadhani', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012400227', name: 'Daffa Hilmi Al Ghazali', months: [true, true, true, true, true, true, true, false, false, false, false, false] },
  { nim: '101012300108', name: 'Dimas Reza Maulana', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012300402', name: 'Dimas Rozi Santoso', months: [true, true, true, true, true, false, false, false, false, false, false, false] },
  { nim: '101012400041', name: 'Dyza Azalia', months: [true, true, true, true, true, false, false, false, false, false, false, false] },
  { nim: '101012400375', name: 'Edric Wijaya', months: [true, true, true, true, false, false, false, false, false, false, false, false] },
  { nim: '101012400278', name: 'Exshya Riandika', months: [true, true, true, true, true, true, true, true, true, true, true, true] },
  { nim: '101012400295', name: 'Fadhel Ahmad Mudzakky', months: [true, true, true, true, true, true, true, true, true, true, true, true] },
  { nim: '101052300066', name: 'Fadhil Alman Ramadhan', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012430032', name: 'Fauzyyah Akifah Sofyan', months: [true, true, true, true, true, true, true, false, false, false, false, false] },
  { nim: '101022300270', name: 'Gerald Olan V. M.', months: [true, true, true, true, false, false, false, false, false, false, false, false] },
  { nim: '101012330062', name: 'Guntur Wahyu Laksono', months: [true, true, true, true, false, false, false, false, false, false, false, false] },
  { nim: '101012330057', name: 'Hamzah Haki Triadi', months: [true, true, true, true, true, false, false, false, false, false, false, false] },
  { nim: '101012300183', name: 'I Made Arya Ardi Nugraha', months: [true, true, true, true, true, false, false, false, false, false, false, false] },
  { nim: '101012400328', name: 'Iqbal Choirul Rasyid', months: [true, true, true, true, false, false, false, false, false, false, false, false] },
  { nim: '101012400087', name: 'Jericko Denovan Hutahaean', months: [true, true, true, true, true, true, true, true, true, true, true, true] },
  { nim: '101012400189', name: 'Jodi Rizky Abdullah', months: [true, true, true, true, true, true, true, true, true, false, false, false] },
  { nim: '101012530037', name: 'Mochamad Fatur Priramadhany', months: [true, true, true, true, true, true, true, true, true, true, true, false] },
  { nim: '101012300217', name: 'Naila Bening Nurani', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
  { nim: '101012400112', name: 'Radithya Rizky Eldifitriano', months: [true, true, true, true, true, true, true, true, true, true, true, true] },
  { nim: '101022300280', name: 'Royal Ramli Wisjtra', months: [true, true, true, true, true, true, true, false, false, false, false, false] },
  { nim: '101012300192', name: 'Zahra Talitha Putri', months: [true, true, true, true, true, true, false, false, false, false, false, false] },
];

export interface BendaharaImportSummary {
  dry_run: boolean;
  master_rows_total: number;
  master_inserted: number;
  dues_rows_total: number;
  dues_inserted: number;
  names_prefilled: number;
  reconciliation: {
    total_in: number;
    total_out: number;
    balance: number;
    paid_slots: number;
    dues_collected: number;
    dues_remaining: number;
  };
}

export async function importBendahara2026Data(
  db: AppDatabase,
  options: {
    apply: boolean;
    actorNim?: string;
    prefillOnboardingNames?: boolean;
  }
): Promise<BendaharaImportSummary> {
  const actorNim = options.actorNim ?? '101012400041';
  const prefillNames = options.prefillOnboardingNames ?? true;

  const [allAssistants, existingPeriodRows] = await Promise.all([
    db.select().from(assistants),
    db
      .select()
      .from(financeDuesPeriods)
      .where(eq(financeDuesPeriods.period_key, '2026/2027')),
  ]);

  const assistantByNim = new Map(allAssistants.map((a) => [a.nim, a]));
  const actor = assistantByNim.get(actorNim);
  if (!actor) {
    throw new Error(`Actor NIM ${actorNim} tidak ditemukan di tabel assistants`);
  }

  for (const row of BENDAHARA_DUES_ROWS) {
    if (!assistantByNim.has(row.nim)) {
      throw new Error(
        `Asisten NIM ${row.nim} (${row.name}) tidak ditemukan di tabel assistants`
      );
    }
  }

  const period = existingPeriodRows[0];
  if (!period) {
    throw new Error('Periode 2026/2027 belum ada di finance_dues_periods');
  }

  const months = generatePeriodMonths(period.start_month, period.months_count);
  if (months.length !== 12) {
    throw new Error(`Expected 12 months for 2026/2027, got ${months.length}`);
  }

  let expectedIn = 0;
  let expectedOut = 0;
  for (const r of BENDAHARA_MASTER_ROWS) {
    if (r.type === 'IN') expectedIn += r.amount;
    else expectedOut += r.amount;
  }
  const expectedPaidSlots = BENDAHARA_DUES_ROWS.reduce(
    (acc, r) => acc + r.months.filter(Boolean).length,
    0
  );

  if (!options.apply) {
    return {
      dry_run: true,
      master_rows_total: BENDAHARA_MASTER_ROWS.length,
      master_inserted: 0,
      dues_rows_total: BENDAHARA_DUES_ROWS.length * 12,
      dues_inserted: 0,
      names_prefilled: BENDAHARA_DUES_ROWS.filter(
        (r) => !assistantByNim.get(r.nim)?.full_name
      ).length,
      reconciliation: {
        total_in: expectedIn,
        total_out: expectedOut,
        balance: expectedIn - expectedOut,
        paid_slots: expectedPaidSlots,
        dues_collected: expectedPaidSlots * period.monthly_amount,
        dues_remaining:
          (BENDAHARA_DUES_ROWS.length * 12 - expectedPaidSlots) *
          period.monthly_amount,
      },
    };
  }

  let masterInserted = 0;
  let duesInserted = 0;
  let namesPrefilled = 0;

  await db.transaction(async (tx) => {
    if (prefillNames) {
      for (const row of BENDAHARA_DUES_ROWS) {
        const current = assistantByNim.get(row.nim)!;
        if (!current.full_name) {
          await tx
            .update(assistants)
            .set({ full_name: row.name, updated_at: new Date() })
            .where(eq(assistants.id, current.id));
          namesPrefilled += 1;
        }
      }
    }

    for (const row of BENDAHARA_MASTER_ROWS) {
      const inserted = await tx
        .insert(financeTransactions)
        .values({
          type: row.type,
          category: row.category,
          source_or_target: row.source_or_target,
          amount: row.amount,
          transaction_date: row.transaction_date,
          external_ref: row.external_ref,
          description: row.description,
          proof_url: row.proof_url,
          status: 'Approved',
          requested_by: actor.id,
          approved_by: actor.id,
          approved_at: new Date(`${row.transaction_date}T12:00:00Z`),
        })
        .onConflictDoNothing({
          target: financeTransactions.external_ref,
        })
        .returning({ id: financeTransactions.id });

      if (inserted.length > 0) masterInserted += 1;
    }

    for (const row of BENDAHARA_DUES_ROWS) {
      const targetAssistant = assistantByNim.get(row.nim)!;
      for (let i = 0; i < months.length; i++) {
        const month = months[i]!;
        const isPaid = Boolean(row.months[i]);
        const inserted = await tx
          .insert(assistantDuesPayments)
          .values({
            assistant_id: targetAssistant.id,
            period_key: period.period_key,
            month_key: month.month_key,
            is_paid: isPaid,
            amount: period.monthly_amount,
            paid_at: isPaid ? new Date(`${month.month_key}-01T12:00:00Z`) : null,
            transaction_id: null,
            updated_by: actor.id,
            updated_at: new Date(),
          })
          .onConflictDoNothing({
            target: [
              assistantDuesPayments.assistant_id,
              assistantDuesPayments.period_key,
              assistantDuesPayments.month_key,
            ],
          })
          .returning({ id: assistantDuesPayments.id });

        if (inserted.length > 0) duesInserted += 1;
      }
    }
  });

  // Post-import reconciliation assertions
  const [importedTxRows, duesCountRows] = await Promise.all([
    db
      .select()
      .from(financeTransactions)
      .where(isNotNull(financeTransactions.external_ref)),
    db
      .select({
        paidSlots: sql<number>`COUNT(*) FILTER (WHERE ${assistantDuesPayments.is_paid} = true)::int`,
      })
      .from(assistantDuesPayments)
      .where(eq(assistantDuesPayments.period_key, '2026/2027')),
  ]);

  let actualIn = 0;
  let actualOut = 0;
  for (const t of importedTxRows) {
    if (t.type === 'IN') actualIn += t.amount;
    else actualOut += t.amount;
  }
  const actualPaidSlots = duesCountRows[0]?.paidSlots ?? 0;

  if (actualIn !== 7613034 || actualOut !== 5443598) {
    throw new Error(
      `Rekonsiliasi MASTER gagal: IN=${actualIn} (expected 7613034), OUT=${actualOut} (expected 5443598)`
    );
  }
  if (actualPaidSlots < 202) {
    throw new Error(
      `Rekonsiliasi UANG KAS gagal: paidSlots=${actualPaidSlots} (< 202)`
    );
  }

  return {
    dry_run: false,
    master_rows_total: BENDAHARA_MASTER_ROWS.length,
    master_inserted: masterInserted,
    dues_rows_total: BENDAHARA_DUES_ROWS.length * 12,
    dues_inserted: duesInserted,
    names_prefilled: namesPrefilled,
    reconciliation: {
      total_in: actualIn,
      total_out: actualOut,
      balance: actualIn - actualOut,
      paid_slots: actualPaidSlots,
      dues_collected: actualPaidSlots * period.monthly_amount,
      dues_remaining:
        (BENDAHARA_DUES_ROWS.length * 12 - actualPaidSlots) *
        period.monthly_amount,
    },
  };
}

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const actorArg = process.argv.find((a) => a.startsWith('--actor-nim='));
  const actorNim = actorArg ? actorArg.split('=')[1] : undefined;

  const dbUrl =
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_dev';
  const { pool, db } = createDatabaseClient(dbUrl);
  try {
    await applySchemaMigrations(db);
    const result = await importBendahara2026Data(db, {
      apply,
      actorNim,
      prefillOnboardingNames: true,
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await pool.end();
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (currentFile === invokedFile) {
  main().catch((err) => {
    console.error('[import-bendahara-2026] Error:', err);
    process.exit(1);
  });
}
