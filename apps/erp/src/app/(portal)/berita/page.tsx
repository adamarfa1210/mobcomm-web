'use client';

import { ArrowRight, Newspaper, Pencil, Search } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { getInitials } from '@/components/ui/avatar-stack';
import { SoftModal } from '@/components/ui/soft-modal';
import {
  UnderlineTabs,
  type UnderlineTabItem,
} from '@/components/ui/underline-tabs';

interface NewsArticleItem {
  id: string;
  title: string;
  slug: string;
  category: string;
  content: string;
  cover_url: string | null;
  target_audience: 'INTERNAL' | 'PUBLIC' | 'BOTH';
  is_featured: boolean;
  is_published: boolean;
  author_name: string;
  created_at: string;
}

function getAudienceBadge(audience: 'INTERNAL' | 'PUBLIC' | 'BOTH'): string {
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

function formatDateShort(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function BeritaInternalPage() {
  const { permissions } = useAuth();
  const canManageNews =
    (permissions['berita.kelola'] ?? 'CRUD') !== 'HIDDEN';

  const [articles, setArticles] = useState<NewsArticleItem[]>([]);
  const [activeFilter, setActiveFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);

  // 15X Modal Baca Artikel Lengkap
  const [selectedArticle, setSelectedArticle] =
    useState<NewsArticleItem | null>(null);

  const loadArticles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/news?filter=ALL', {
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { articles: NewsArticleItem[] };
        setArticles(data.articles ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles]);

  const filterTabs: readonly UnderlineTabItem[] = useMemo(() => {
    const featured = articles.filter((a) => a.is_featured).length;
    return [
      { id: 'ALL', label: `Semua (${articles.length})` },
      { id: 'FEATURED', label: `Featured (${featured})` },
      { id: 'INTERNAL', label: 'Internal' },
      { id: 'PUBLIC', label: 'Publik' },
    ];
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (activeFilter === 'FEATURED' && !art.is_featured) return false;
      if (
        activeFilter === 'INTERNAL' &&
        art.target_audience !== 'INTERNAL' &&
        art.target_audience !== 'BOTH'
      ) {
        return false;
      }
      if (
        activeFilter === 'PUBLIC' &&
        art.target_audience !== 'PUBLIC' &&
        art.target_audience !== 'BOTH'
      ) {
        return false;
      }
      if (q) {
        return (
          art.title.toLowerCase().includes(q) ||
          art.content.toLowerCase().includes(q) ||
          art.author_name.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [articles, activeFilter, searchQuery]);

  const featuredHero =
    filteredArticles.find((a) => a.is_featured) ?? filteredArticles[0] ?? null;
  const remainingArticles = featuredHero
    ? filteredArticles.filter((a) => a.id !== featuredHero.id)
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-bold tracking-tight text-[#111827]">
          Berita &amp; Pengumuman Lab
        </h1>

        {canManageNews ? (
          <Link
            href="/berita/kelola"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 text-[13px] font-semibold text-[#111827] shadow-2xs hover:bg-[#F8F9FA]"
          >
            <Pencil className="h-3.5 w-3.5 text-[#4B5563]" strokeWidth={1.75} />
            <span>Kelola Berita</span>
          </Link>
        ) : null}
      </div>

      {/* Filter Tabs Left + Search Right (12) */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E5E7EB]">
        <div className="-mb-px">
          <UnderlineTabs
            tabs={filterTabs}
            activeTab={activeFilter}
            onTabChange={setActiveFilter}
          />
        </div>

        <div className="relative mb-2 w-full sm:w-[240px]">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#9CA3AF]"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari berita atau pengumuman..."
            aria-label="Cari berita atau pengumuman"
            className="h-8 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-[190px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          <div className="grid gap-4 md:grid-cols-2">
            <div className="h-[140px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
            <div className="h-[140px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]" />
          </div>
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="py-12 text-center text-[13px] text-[#6B7280]">
          Belum ada artikel berita pada filter ini.
        </div>
      ) : (
        <div className="space-y-5">
          {/* Featured Story Hero Card */}
          {featuredHero ? (
            <article className="grid overflow-hidden rounded-xl border border-[#E5E7EB] bg-white lg:grid-cols-12">
              <div
                className="relative flex min-h-[180px] flex-col justify-between overflow-hidden bg-[#0D1318] p-5 text-white lg:col-span-5"
                style={{
                  background: featuredHero.cover_url
                    ? undefined
                    : 'radial-gradient(circle at 80% 20%, rgba(16,185,129,0.22), rgba(15,23,42,0.98) 65%)',
                }}
              >
                {featuredHero.cover_url ? (
                  <>
                    <img
                      src={featuredHero.cover_url}
                      alt={featuredHero.title}
                      className="absolute inset-0 h-full w-full object-cover opacity-55"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/30" />
                  </>
                ) : null}
                <div className="relative">
                  <span className="inline-flex rounded-full bg-[#1E293B]/90 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-[#FBBF24] uppercase">
                    Featured Story
                  </span>
                </div>
                <div className="relative mt-6 text-[17px] leading-snug font-bold">
                  {featuredHero.title}
                </div>
              </div>

              <div className="flex flex-col justify-between gap-4 p-5 lg:col-span-7">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getAudienceBadge(
                        featuredHero.target_audience
                      )}`}
                    >
                      {featuredHero.target_audience} ·{' '}
                      {featuredHero.target_audience === 'BOTH'
                        ? 'Internal & Portal Publik'
                        : featuredHero.category}
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      {featuredHero.is_featured ? 'Prioritas #1' : featuredHero.category}
                    </span>
                  </div>

                  <h2 className="mt-3 text-[18px] font-bold leading-snug text-[#111827]">
                    {featuredHero.title}
                  </h2>
                  <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-[#4B5563]">
                    {featuredHero.content}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F3F4F6] pt-3">
                  <div className="flex items-center gap-2.5 text-[12px] text-[#6B7280]">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#112A26] text-[10px] font-bold text-white">
                      {getInitials(featuredHero.author_name)}
                    </span>
                    <span>
                      {featuredHero.author_name} · Dipublikasikan{' '}
                      {formatDateShort(featuredHero.created_at)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedArticle(featuredHero)}
                    className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#2563EB] hover:underline"
                  >
                    <span>Baca Selengkapnya</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </article>
          ) : null}

          {/* 2-Column Grid for Remaining Articles */}
          {remainingArticles.length > 0 ? (
            <div className="grid gap-4 md:grid-cols-2">
              {remainingArticles.map((art) => (
                <article
                  key={art.id}
                  className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-5 transition-shadow hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${getAudienceBadge(
                          art.target_audience
                        )}`}
                      >
                        {art.target_audience}
                      </span>
                      <span className="text-[11px] text-[#6B7280]">
                        {formatDateShort(art.created_at)}
                      </span>
                    </div>

                    <h3 className="mt-2.5 text-[15px] font-bold leading-snug text-[#111827]">
                      {art.title}
                    </h3>

                    <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-[#4B5563]">
                      {art.content}
                    </p>
                  </div>

                  <div className="mt-4 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedArticle(art)}
                      className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#2563EB] hover:underline"
                    >
                      <span>
                        Oleh {art.author_name} · Baca selengkapnya
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* 15X Modal Baca Artikel Lengkap */}
      <SoftModal
        open={Boolean(selectedArticle)}
        title={selectedArticle?.title ?? 'Artikel Berita'}
        subtitle={
          selectedArticle
            ? `${selectedArticle.category} · Oleh ${selectedArticle.author_name}`
            : undefined
        }
        icon={<Newspaper className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setSelectedArticle(null)}
        maxWidthClass="max-w-[560px]"
        footer={
          <button
            type="button"
            onClick={() => setSelectedArticle(null)}
            className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
          >
            Tutup
          </button>
        }
      >
        {selectedArticle ? (
          <div className="flex flex-col gap-3 text-[13px]">
            {selectedArticle.cover_url ? (
              <img
                src={selectedArticle.cover_url}
                alt={selectedArticle.title}
                className="max-h-[240px] w-full rounded-xl border border-[#E5E7EB] object-cover"
              />
            ) : null}
            <p className="whitespace-pre-line leading-relaxed text-[#374151]">
              {selectedArticle.content}
            </p>
          </div>
        ) : null}
      </SoftModal>
    </div>
  );
}
