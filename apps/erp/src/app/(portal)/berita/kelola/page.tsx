'use client';

import type { NewsTargetAudience } from '@mobcomm/shared';
import {
  ArrowDown,
  ArrowUp,
  FileEdit,
  Plus,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { Dropzone } from '@/components/ui/dropzone';
import { Pagination } from '@/components/ui/pagination';
import { SoftModal } from '@/components/ui/soft-modal';
import type { UnderlineTabItem } from '@/components/ui/underline-tabs';
import { invalidateTopics, useRealtimeQuery } from '@/lib/realtime-cache';
import { uploadMediaFile } from '@/lib/upload-media';

interface NewsArticleItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  content: string;
  cover_url: string | null;
  target_audience: NewsTargetAudience;
  is_featured: boolean;
  is_published: boolean;
  sort_order: number;
  author_name: string;
}

const EDITOR_MODAL_TABS: readonly UnderlineTabItem[] = [
  { id: 'konten', label: 'Konten' },
  { id: 'publikasi', label: 'Publikasi & Prioritas' },
];

function getAudiencePill(audience: NewsTargetAudience): string {
  switch (audience) {
    case 'INTERNAL':
      return 'bg-[#FEF3C7] text-[#B45309]';
    case 'PUBLIC':
      return 'bg-[#ECFDF5] text-[#15803D]';
    case 'BOTH':
    default:
      return 'bg-[#EFF6FF] text-[#2563EB]';
  }
}

const PAGE_SIZE = 8;

export default function KelolaBeritaPage() {
  const { user, permissions, loading: authLoading } = useAuth();
  const canManageNews = permissions['berita.kelola'] === 'CRUD';
  const [currentPage, setCurrentPage] = useState(1);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15Y-A / 15Y-B Modal Tulis / Edit Berita (2 Tab Tanpa Kotak)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<string>('konten');
  const [editingArticle, setEditingArticle] =
    useState<NewsArticleItem | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Pengumuman');
  const [content, setContent] = useState('');
  const [targetAudience, setTargetAudience] =
    useState<NewsTargetAudience>('INTERNAL');
  const [isFeatured, setIsFeatured] = useState(false);
  const [isPublished, setIsPublished] = useState(true);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // 15Z Modal Konfirmasi Hapus Berita
  const [deleteTarget, setDeleteTarget] = useState<NewsArticleItem | null>(
    null
  );
  const [deleting, setDeleting] = useState(false);

  const {
    data: newsData,
    isLoading: loading,
    refresh: loadArticles,
  } = useRealtimeQuery<{ articles: NewsArticleItem[] }>(
    canManageNews ? '/api/news?filter=ALL' : null,
    {
      topics: ['news'],
      staleTimeMs: 5000,
    }
  );

  const articles = useMemo(() => newsData?.articles ?? [], [newsData]);

  const totalPages = Math.max(1, Math.ceil(articles.length / PAGE_SIZE));
  const paginatedArticles = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return articles.slice(start, start + PAGE_SIZE);
  }, [articles, currentPage]);

  function openCreateModal() {
    setEditingArticle(null);
    setEditorTab('konten');
    setTitle('');
    setCategory('Pengumuman');
    setContent('');
    setTargetAudience('INTERNAL');
    setIsFeatured(false);
    setIsPublished(true);
    setCoverFile(null);
    setEditorOpen(true);
  }

  function openEditModal(art: NewsArticleItem) {
    setEditingArticle(art);
    setEditorTab('konten');
    setTitle(art.title);
    setCategory(art.category);
    setContent(art.content);
    setTargetAudience(art.target_audience);
    setIsFeatured(art.is_featured);
    setIsPublished(art.is_published);
    setCoverFile(null);
    setEditorOpen(true);
  }

  async function handleSaveArticle() {
    if (title.trim().length < 3 || content.trim().length < 10) {
      setFeedback({
        type: 'error',
        text: 'Judul (min. 3 karakter) dan isi berita (min. 10 karakter) wajib diisi',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      let coverUrl: string | null = editingArticle?.cover_url ?? null;
      if (coverFile) {
        try {
          coverUrl = await uploadMediaFile(coverFile, 'news-covers', {
            aspectRatio16x9: true,
          });
        } catch (err) {
          setFeedback({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Gagal mengunggah gambar cover berita',
          });
          return;
        }
      }

      const url = editingArticle
        ? `/api/news/${editingArticle.id}`
        : '/api/news';
      const method = editingArticle ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: title.trim(),
          category,
          content: content.trim(),
          cover_url: coverUrl,
          target_audience: targetAudience,
          is_featured: isFeatured,
          is_published: isPublished,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: data.message ?? 'Gagal menyimpan artikel berita',
        });
        return;
      }

      setEditorOpen(false);
      setFeedback({
        type: 'success',
        text: editingArticle
          ? 'Artikel berita berhasil diperbarui.'
          : 'Artikel berita baru berhasil diterbitkan.',
      });
      invalidateTopics(['news', 'dashboard']);
      await loadArticles();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleFeatured(art: NewsArticleItem) {
    setFeedback(null);
    const res = await fetch(`/api/news/${art.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        title: art.title,
        category: art.category,
        content: art.content,
        cover_url: art.cover_url,
        target_audience: art.target_audience,
        is_featured: !art.is_featured,
        is_published: art.is_published,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal memperbarui status featured artikel',
      });
      return;
    }
    invalidateTopics(['news', 'dashboard']);
    await loadArticles();
  }

  async function handleReorder(articleId: string, direction: 'UP' | 'DOWN') {
    setFeedback(null);
    const res = await fetch(`/api/news/${articleId}/reorder`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ direction }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal mengubah urutan prioritas berita',
      });
      return;
    }
    invalidateTopics(['news', 'dashboard']);
    await loadArticles();
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/news/${deleteTarget.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menghapus artikel berita',
        });
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      setFeedback({
        type: 'success',
        text: 'Artikel berita berhasil dihapus.',
      });
      invalidateTopics(['news', 'dashboard']);
      await loadArticles();
    } finally {
      setDeleting(false);
    }
  }

  if (!authLoading && user && !canManageNews) {
    return (
      <div className="rounded-xl border border-[#FEE2E2] bg-[#FEF2F2] p-6">
        <h1 className="text-[16px] font-bold text-[#991B1B]">
          Akses Kelola Berita Ditolak
        </h1>
        <p className="mt-1.5 text-[13px] text-[#7F1D1D]">
          Jabatan Anda ({user.jabatan.name}) tidak memiliki izin untuk mengelola
          artikel berita internal.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Kelola Berita &amp; Prioritas
        </h1>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3.5 text-[13px] font-semibold text-white hover:bg-[#111827]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Tulis Berita</span>
        </button>
      </div>

      {feedback ? (
        <div
          className={`rounded-lg px-4 py-2.5 text-[13px] font-medium ${
            feedback.type === 'success'
              ? 'bg-[#ECFDF5] text-[#15803D]'
              : 'bg-[#FEF2F2] text-[#DC2626]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="rounded-xl border border-[#E5E7EB] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[12px] font-semibold text-[#4B5563]">
                <th className="px-4 py-2.5">Prioritas</th>
                <th className="px-4 py-2.5">Judul Artikel Berita</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">Featured</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Memuat daftar berita...
                  </td>
                </tr>
              ) : paginatedArticles.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-[13px] text-[#6B7280]"
                  >
                    Belum ada artikel berita.
                  </td>
                </tr>
              ) : (
                paginatedArticles.map((art, idx) => {
                  const globalIndex = (currentPage - 1) * PAGE_SIZE + idx;
                  return (
                    <tr key={art.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="w-6 text-[12px] font-medium text-[#6B7280]">
                            #{globalIndex + 1}
                          </span>
                          <button
                            type="button"
                            disabled={globalIndex === 0}
                            onClick={() => void handleReorder(art.id, 'UP')}
                            aria-label={`Naikkan urutan ${art.title}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] disabled:opacity-30"
                          >
                            <ArrowUp
                              className="h-3.5 w-3.5"
                              strokeWidth={1.75}
                            />
                          </button>
                          <button
                            type="button"
                            disabled={globalIndex === articles.length - 1}
                            onClick={() => void handleReorder(art.id, 'DOWN')}
                            aria-label={`Turunkan urutan ${art.title}`}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] disabled:opacity-30"
                          >
                            <ArrowDown
                              className="h-3.5 w-3.5"
                              strokeWidth={1.75}
                            />
                          </button>
                        </div>
                      </td>
                      <td className="min-w-[240px] px-4 py-3 font-semibold text-[#111827]">
                        {art.title}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${getAudiencePill(
                            art.target_audience
                          )}`}
                        >
                          {art.target_audience}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={art.is_featured}
                          aria-label={`Toggle featured ${art.title}`}
                          onClick={() => void handleToggleFeatured(art)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                            art.is_featured ? 'bg-[#2563EB]' : 'bg-[#E5E7EB]'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                              art.is_featured
                                ? 'translate-x-4.5'
                                : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            art.is_published
                              ? 'bg-[#ECFDF5] text-[#15803D]'
                              : 'bg-[#F3F4F6] text-[#4B5563]'
                          }`}
                        >
                          {art.is_published ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2 text-[12px] font-medium">
                          <button
                            type="button"
                            onClick={() => openEditModal(art)}
                            className="text-[#374151] hover:text-[#111827] hover:underline"
                          >
                            Edit
                          </button>
                          <span className="text-[#D1D5DB]">·</span>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(art)}
                            className="text-[#DC2626] hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-[#EAECF0] px-4 py-3">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </div>
      </div>

      {/* 15Y-A / 15Y-B Modal Tulis / Edit Berita (2 Tab Tanpa Kotak) */}
      <SoftModal
        open={editorOpen}
        title={editingArticle ? 'Edit Artikel Berita' : 'Tulis Artikel Berita'}
        subtitle="Publikasi Internal & Web Profil Publik"
        icon={<FileEdit className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setEditorOpen(false)}
        tabs={EDITOR_MODAL_TABS}
        activeTab={editorTab}
        onTabChange={setEditorTab}
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveArticle()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Berita'}
            </button>
          </>
        }
      >
        {editorTab === 'konten' ? (
          <div className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="news-title"
                className="text-[13px] font-medium text-[#111827]"
              >
                Judul Berita *
              </label>
              <input
                id="news-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Pendaftaran Rekruitmen Asisten Baru 2027"
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="news-cat"
                className="text-[13px] font-medium text-[#111827]"
              >
                Kategori
              </label>
              <select
                id="news-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                <option value="Pengumuman">Pengumuman</option>
                <option value="Keuangan">Keuangan</option>
                <option value="Riset & Publikasi">Riset &amp; Publikasi</option>
                <option value="Kegiatan">Kegiatan</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="news-content"
                className="text-[13px] font-medium text-[#111827]"
              >
                Isi Berita *
              </label>
              <textarea
                id="news-content"
                rows={5}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Tuliskan isi pengumuman atau artikel berita..."
                className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="news-target"
                className="text-[13px] font-medium text-[#111827]"
              >
                Target Audiens *
              </label>
              <select
                id="news-target"
                value={targetAudience}
                onChange={(e) =>
                  setTargetAudience(e.target.value as NewsTargetAudience)
                }
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                <option value="INTERNAL">INTERNAL (Portal ERP Saja)</option>
                <option value="PUBLIC">PUBLIC (Web Profil Lab)</option>
                <option value="BOTH">BOTH (Internal + Web Profil)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="news-cover"
                className="text-[13px] font-medium text-[#111827]"
              >
                Foto Cover 16:9 (Opsional)
              </label>
              <Dropzone
                id="news-cover"
                accept="image/*"
                title="Pilih atau seret cover berita 16:9"
                subtitle="Auto-convert WebP"
                selectedFileName={coverFile?.name ?? null}
                onFileSelect={setCoverFile}
              />
            </div>

            <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#111827]">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="h-4 w-4 rounded border-[#D1D5DB]"
              />
              <span>Tandai sebagai Featured Story</span>
            </label>

            <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#111827]">
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
                className="h-4 w-4 rounded border-[#D1D5DB]"
              />
              <span>Publikasikan langsung</span>
            </label>
          </div>
        )}
      </SoftModal>

      {/* 15Z Modal Konfirmasi Hapus Berita */}
      <SoftModal
        open={Boolean(deleteTarget)}
        title="Yakin hapus artikel berita ini?"
        subtitle={deleteTarget?.title}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeleteTarget(null)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deleting ? 'Menghapus...' : 'Hapus Berita'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-[#4B5563]">
          Artikel{' '}
          <span className="font-semibold text-[#111827]">
            {deleteTarget?.title}
          </span>{' '}
          akan dihapus permanen.
        </p>
      </SoftModal>
    </div>
  );
}
