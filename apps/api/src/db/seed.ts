import {
  applySchemaMigrations,
  closeDefaultDb,
  createDatabaseClient,
  seedDefaultRbacAndUsers,
} from './index.js';
import {
  assistants,
  auditLogs,
  cmsItems,
  cmsSections,
  financeTransactions,
  newsArticles,
  prokerDivisions,
  prokerMembers,
  prokers,
  prokerTasks,
} from './schema.js';
import { eq } from 'drizzle-orm';

async function main(): Promise<void> {
  const dbUrl =
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5433/erp_mobcomm_dev';
  const { pool, db } = createDatabaseClient(dbUrl);
  try {
    await applySchemaMigrations(db);
    await seedDefaultRbacAndUsers(db);

    const existingTx = await db.select().from(financeTransactions);
    if (existingTx.length === 0) {
      const koorRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210001'));
      const bendaharaRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210088'));
      const kadivRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210105'));

      const koorId = koorRows[0]?.id;
      const bendaharaId = bendaharaRows[0]?.id ?? koorId;
      const kadivId = kadivRows[0]?.id ?? koorId;

      if (koorId && bendaharaId && kadivId) {
        const todayStr = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Jakarta',
        }).format(new Date());
        await db.insert(financeTransactions).values([
          {
            type: 'IN',
            category: 'Kas Asisten',
            source_or_target: 'Iuran Kas Rutin Bulan Oktober 2026',
            amount: 1200000,
            transaction_date: todayStr,
            description: 'Iuran kas rutin 24 asisten aktif @Rp50.000',
            status: 'Approved',
            requested_by: bendaharaId,
            approved_by: bendaharaId,
            approved_at: new Date(),
          },
          {
            type: 'IN',
            category: 'Pemasukan',
            source_or_target: 'Hibah Operasional Praktikum Semester Ganjil',
            amount: 3500000,
            transaction_date: todayStr,
            description: 'Dana dukungan operasional lab dari fakultas',
            status: 'Approved',
            requested_by: koorId,
            approved_by: bendaharaId,
            approved_at: new Date(),
          },
          {
            type: 'OUT',
            category: 'Pengeluaran Lab',
            source_or_target: 'Pembelian Modul SDR & Konektor SMA',
            amount: 950000,
            transaction_date: todayStr,
            description: 'Pengadaan komponen praktikum sistem komunikasi',
            status: 'Approved',
            requested_by: kadivId,
            approved_by: bendaharaId,
            approved_at: new Date(),
          },
          {
            type: 'OUT',
            category: 'Pengeluaran Proker',
            source_or_target: 'Konsumsi & Sertifikat Workshop 5G OpenRAN',
            amount: 600000,
            transaction_date: todayStr,
            description: 'Pengajuan dana konsumsi peserta workshop',
            status: 'Pending',
            requested_by: kadivId,
          },
          {
            type: 'IN',
            category: 'Kas Asisten',
            source_or_target: 'Setoran Kas Asisten Divisi Riset (November)',
            amount: 350000,
            transaction_date: todayStr,
            description: 'Setoran kolektif 7 asisten divisi riset',
            status: 'Pending',
            requested_by: kadivId,
          },
        ]);
      }
    }

    const existingProkers = await db.select().from(prokers);
    if (existingProkers.length === 0) {
      const koorRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210001'));
      const bendaharaRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210088'));
      const kadivRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210105'));

      const koorId = koorRows[0]?.id;
      const bendaharaId = bendaharaRows[0]?.id ?? koorId;
      const kadivId = kadivRows[0]?.id ?? koorId;

      if (koorId && bendaharaId && kadivId) {
        const [activeProker] = await db
          .insert(prokers)
          .values({
            name: 'Workshop 5G & OpenRAN Telkom University 2026',
            description:
              'Pelatihan intensif arsitektur jaringan 5G dan implementasi USRP OpenRAN bagi mahasiswa',
            status: 'BERJALAN',
            lead_assistant_id: kadivId,
            start_date: '2026-11-15',
            end_date: '2026-12-20',
            created_by: koorId,
          })
          .returning();

        if (activeProker) {
          const [divAcara, divTeknis, divPublikasi] = await db
            .insert(prokerDivisions)
            .values([
              {
                proker_id: activeProker.id,
                name: 'Divisi Acara',
                color: '#2563EB',
              },
              {
                proker_id: activeProker.id,
                name: 'Divisi Teknis & Lab',
                color: '#15803D',
              },
              {
                proker_id: activeProker.id,
                name: 'Divisi Publikasi',
                color: '#7C3AED',
              },
            ])
            .returning();

          await db.insert(prokerMembers).values([
            {
              proker_id: activeProker.id,
              assistant_id: kadivId,
              proker_role: 'Penanggung Jawab',
              proker_division_id: null,
            },
            {
              proker_id: activeProker.id,
              assistant_id: bendaharaId,
              proker_role: 'Inti',
              proker_division_id: null,
            },
            {
              proker_id: activeProker.id,
              assistant_id: koorId,
              proker_role: 'Kepala Divisi',
              proker_division_id: divTeknis?.id ?? null,
            },
          ]);

          if (divAcara && divTeknis && divPublikasi) {
            await db.insert(prokerTasks).values([
              {
                proker_id: activeProker.id,
                title: 'Finalisasi Rundown & Pemateri Sesi OpenRAN',
                target_division_id: divAcara.id,
                description: 'Menyusun jadwal 2 hari workshop dan konfirmasi pemateri utama',
                due_date: '2026-12-05',
                status: 'Done',
                created_by: kadivId,
              },
              {
                proker_id: activeProker.id,
                title: 'Kalibrasi 6 Unit USRP B210 & Server Core 5G',
                target_division_id: divTeknis.id,
                description: 'Pengujian throughput dan sinkronisasi clock USRP di meja praktikum',
                due_date: '2026-12-10',
                status: 'On Progress',
                external_links: ['https://openairinterface.org'],
                created_by: kadivId,
              },
              {
                proker_id: activeProker.id,
                title: 'Desain Poster & Pembukaan Registrasi Peserta',
                target_division_id: divPublikasi.id,
                description: 'Publikasi poster utama ke Instagram resmi Mobcomm Lab',
                due_date: '2026-12-12',
                status: 'Pending',
                created_by: kadivId,
              },
            ]);
          }
        }

        const [slotProker] = await db
          .insert(prokers)
          .values({
            name: 'Kunjungan Industri Telekomunikasi Seluler 2027',
            status: 'PERLU_DILENGKAPI',
            lead_assistant_id: koorId,
            created_by: koorId,
          })
          .returning();

        if (slotProker) {
          await db.insert(prokerMembers).values({
            proker_id: slotProker.id,
            assistant_id: koorId,
            proker_role: 'Penanggung Jawab',
            proker_division_id: null,
          });
        }
      }
    }

    const existingNews = await db.select().from(newsArticles);
    if (existingNews.length === 0) {
      const koorRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210001'));
      const koorId = koorRows[0]?.id;

      if (koorId) {
        await db.insert(newsArticles).values([
          {
            title: 'Standar Operasional Peminjaman Perangkat USRP & Spectrum Analyzer',
            slug: 'sop-peminjaman-usrp-spectrum-analyzer-2026',
            category: 'Pengumuman',
            content:
              'Seluruh asisten riset dan praktikan wajib mengisi logbook kalibrasi sebelum menggunakan perangkat USRP B210 dan Spectrum Analyzer Rohde & Schwarz di ruang lab.',
            target_audience: 'INTERNAL',
            is_featured: true,
            is_published: true,
            sort_order: 1,
            created_by: koorId,
          },
          {
            title: 'Tim Riset Mobcomm Raih Best Paper Award pada Konferensi IEEE 6G',
            slug: 'tim-riset-mobcomm-best-paper-ieee-6g',
            category: 'Prestasi',
            content:
              'Kolaborasi riset asisten Mobile Communication Laboratory berhasil mempublikasikan arsitektur OpenRAN hemat daya pada konferensi internasional IEEE.',
            target_audience: 'BOTH',
            is_featured: true,
            is_published: true,
            sort_order: 2,
            created_by: koorId,
          },
          {
            title: 'Pendaftaran Rekruitmen Asisten Baru Mobile Communication Lab 2027',
            slug: 'rekruitmen-asisten-baru-mobcomm-2027',
            category: 'Kegiatan Lab',
            content:
              'Pendaftaran asisten baru dibuka untuk mahasiswa S1 Teknik Telekomunikasi yang berminat pada bidang jaringan seluler, SDR, dan protokol telekomunikasi.',
            target_audience: 'PUBLIC',
            is_featured: false,
            is_published: true,
            sort_order: 3,
            created_by: koorId,
          },
        ]);
      }
    }

    const existingCms = await db.select().from(cmsSections);
    if (existingCms.length === 0) {
      const koorRows = await db
        .select()
        .from(assistants)
        .where(eq(assistants.nim, '1101210001'));
      const koorId = koorRows[0]?.id ?? null;

      const [heroSec, researchSec] = await db
        .insert(cmsSections)
        .values([
          {
            section_key: 'hero',
            title: 'Mobile Communication Laboratory — Telkom University',
            subtitle:
              'Pusat riset dan praktikum jaringan seluler 5G/6G, OpenRAN, Software-Defined Radio, dan komunikasi nirkabel generasi lanjut.',
            banner_url: '/assets/logo-mobcomm.png',
            updated_by: koorId,
          },
          {
            section_key: 'research_pillars',
            title: 'Fokus Riset & Inovasi Laboratorium',
            subtitle:
              'Tiga pilar riset utama Mobile Communication Laboratory',
            updated_by: koorId,
          },
        ])
        .returning();

      if (heroSec && researchSec) {
        await db.insert(cmsItems).values([
          {
            section_id: researchSec.id,
            title: '5G/6G Core & OpenRAN Architecture',
            description: 'Eksperimen jaringan seluler terbuka berbasis OpenAirInterface dan srsRAN',
            sort_order: 1,
          },
          {
            section_id: researchSec.id,
            title: 'Software-Defined Radio & RF Propagation',
            description: 'Pemodelan kanal propagasi gelombang milimeter dan implementasi USRP',
            sort_order: 2,
          },
        ]);
      }
    }

    await db.insert(auditLogs).values({
      entity_type: 'system',
      entity_id: 'm4-calendar-berita-cms',
      action: 'SEED_M4',
      performed_by: 'system:seed',
      details: { milestone: 'M4' },
    });
    console.log('Database seeded successfully (M0 + M1 + M2 + M3 + M4 Calendar/News/CMS).');
  } finally {
    await pool.end();
    await closeDefaultDb();
  }
}

main().catch((err: unknown) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
