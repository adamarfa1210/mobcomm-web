'use client';

import { isSafeUrlOrUploadPath, type ProkerTaskStatus } from '@mobcomm/shared';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  Clock,
  ExternalLink,
  EyeOff,
  FileText,
  Filter,
  Info,
  Plus,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
} from 'react';
import { AvatarStack, getInitials } from '@/components/ui/avatar-stack';
import { Dropzone } from '@/components/ui/dropzone';
import { SoftModal } from '@/components/ui/soft-modal';
import type { UnderlineTabItem } from '@/components/ui/underline-tabs';
import {
  invalidateTopics,
  prefetchRouteData,
  useRealtimeQuery,
} from '@/lib/realtime-cache';
import { uploadMediaFile } from '@/lib/upload-media';

interface ProkerDivision {
  id: string;
  name: string;
  color: string;
}

interface TaskStatusRequestItem {
  id: string;
  target_status: ProkerTaskStatus;
  progress_description: string;
  image_urls: string[];
  external_links: string[];
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requester_name: string;
  reviewer_name: string | null;
}

interface ProkerTaskItem {
  id: string;
  title: string;
  target_division_id: string | null;
  is_all_divisions?: boolean;
  division: ProkerDivision | null;
  description: string | null;
  image_urls: string[];
  external_links: string[];
  due_date: string | null;
  status: ProkerTaskStatus;
  is_hidden: boolean;
  creator_name: string;
  status_requests: TaskStatusRequestItem[];
}

interface ProkerDetailData {
  proker: {
    id: string;
    name: string;
    status: string;
    start_date: string | null;
    end_date: string | null;
  };
  divisions: ProkerDivision[];
  tasks: ProkerTaskItem[];
  current_member_access: {
    proker_role: string | null;
    proker_division_id: string | null;
    can_view_panitia?: boolean;
    can_view_kanban?: boolean;
    can_view_all_divisions_kanban?: boolean;
    can_create_task: boolean;
    allowed_task_division_ids?: string[];
    can_direct_change_status: boolean;
    can_approve_progress: boolean;
    can_hide_or_delete_task: boolean;
    can_submit_progress?: boolean;
    can_create_all_divisions_task?: boolean;
    can_manage_all_divisions_task?: boolean;
    can_submit_all_divisions_task?: boolean;
    can_view_progress?: boolean;
    can_view_calendar?: boolean;
    can_view_settings?: boolean;
  };
}

const KANBAN_COLUMNS: ReadonlyArray<{
  status: ProkerTaskStatus;
  label: string;
  dotColor: string;
}> = [
  { status: 'Pending', label: 'Pending', dotColor: 'bg-[#6B7280]' },
  { status: 'On Progress', label: 'On Progress', dotColor: 'bg-[#2563EB]' },
  { status: 'Done', label: 'Done', dotColor: 'bg-[#15803D]' },
];

const PROGRESS_MODAL_TABS: readonly UnderlineTabItem[] = [
  { id: 'deskripsi', label: 'Deskripsi Progres' },
  { id: 'lampiran', label: 'Lampiran' },
];

export default function KanbanProkerPage() {
  const params = useParams<{ id: string }>();
  const prokerId = params.id;

  const [searchQuery, setSearchQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<string>('ALL');
  const [onlyPendingAcc, setOnlyPendingAcc] = useState(false);
  const [sortByDueDate, setSortByDueDate] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // 15K Modal Tambah Task Kanban (triggered ONLY via + icon on column headers)
  const [createTaskOpen, setCreateTaskOpen] = useState(false);
  const [newTaskColumnStatus, setNewTaskColumnStatus] =
    useState<ProkerTaskStatus>('Pending');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDivisionId, setNewTaskDivisionId] = useState('');
  const [newTaskDescription, setNewTaskDescription] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [newTaskLink, setNewTaskLink] = useState('');
  const [newTaskFile, setNewTaskFile] = useState<File | null>(null);
  const [createModalError, setCreateModalError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // 15G Modal Detail Task Kanban
  const [selectedTask, setSelectedTask] = useState<ProkerTaskItem | null>(null);

  // 15B-A / 15B-B Modal Ajukan Perubahan Status (2 Tab: Deskripsi Progres | Lampiran)
  const [progressModalOpen, setProgressModalOpen] = useState(false);
  const [progressTab, setProgressTab] = useState<string>('deskripsi');
  const [targetStatus, setTargetStatus] =
    useState<ProkerTaskStatus>('On Progress');
  const [progressDesc, setProgressDesc] = useState('');
  const [progressLink, setProgressLink] = useState('');
  const [progressFile, setProgressFile] = useState<File | null>(null);
  const [progressModalError, setProgressModalError] = useState<string | null>(
    null
  );
  const [progressSubmitting, setProgressSubmitting] = useState(false);

  // 15L Modal Konfirmasi Hapus Task
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);

  const {
    data: detailData,
    isLoading: loading,
    refresh: refreshDetail,
  } = useRealtimeQuery<ProkerDetailData>(`/api/prokers/${prokerId}`, {
    topics: ['prokers'],
    staleTimeMs: 4000,
  });

  const detail = detailData ?? null;
  const access = detail?.current_member_access;
  const canViewKanban = access?.can_view_kanban !== false;
  const canViewAllDivisionsKanban = Boolean(
    access?.can_view_all_divisions_kanban
  );
  const canCreateAllDivisionsTask = Boolean(
    access?.can_create_all_divisions_task
  );

  const allowedCreateDivisions = useMemo(() => {
    const allDivs = detail?.divisions ?? [];
    const allowedIds = access?.allowed_task_division_ids;
    if (!allowedIds) return allDivs;
    return allDivs.filter((d) => allowedIds.includes(d.id));
  }, [detail?.divisions, access?.allowed_task_division_ids]);

  const detailHref = useMemo(() => {
    if (!access) return `/proker/${prokerId}/panitia`;
    if (access.can_view_panitia !== false) return `/proker/${prokerId}/panitia`;
    if (access.can_view_progress !== false) return `/proker/${prokerId}/progress`;
    if (access.can_view_calendar !== false) return `/proker/${prokerId}/calendar`;
    if (access.can_view_settings !== false) return `/proker/${prokerId}/settings`;
    return null;
  }, [access, prokerId]);

  useEffect(() => {
    if (!newTaskDivisionId) {
      if (canCreateAllDivisionsTask) {
        setNewTaskDivisionId('ALL_DIVISIONS');
      } else if (allowedCreateDivisions[0]) {
        setNewTaskDivisionId(allowedCreateDivisions[0].id);
      }
    }
  }, [allowedCreateDivisions, canCreateAllDivisionsTask, newTaskDivisionId]);

  async function loadDetail() {
    invalidateTopics(['prokers', 'dashboard']);
    await refreshDetail();
  }

  const isPaused = detail?.proker.status === 'PAUSED';

  const visibleTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = (detail?.tasks ?? []).filter((t) => {
      if (canViewAllDivisionsKanban && divisionFilter !== 'ALL') {
        if (divisionFilter === 'ALL_DIVISIONS') {
          if (!t.is_all_divisions) return false;
        } else if (t.target_division_id !== divisionFilter) {
          return false;
        }
      }
      if (
        onlyPendingAcc &&
        !t.status_requests.some((r) => r.approval_status === 'PENDING')
      ) {
        return false;
      }
      if (q) {
        const matchTitle = t.title.toLowerCase().includes(q);
        const matchDiv = (t.division?.name ?? '').toLowerCase().includes(q);
        const matchCreator = t.creator_name.toLowerCase().includes(q);
        return matchTitle || matchDiv || matchCreator;
      }
      return true;
    });

    if (sortByDueDate) {
      return [...list].sort((a, b) =>
        (a.due_date ?? '9999-12-31').localeCompare(b.due_date ?? '9999-12-31')
      );
    }
    return list;
  }, [
    detail?.tasks,
    canViewAllDivisionsKanban,
    divisionFilter,
    onlyPendingAcc,
    searchQuery,
    sortByDueDate,
  ]);

  const totalTasks = (detail?.tasks ?? []).length;
  const doneTasks = (detail?.tasks ?? []).filter(
    (t) => t.status === 'Done'
  ).length;
  const donePct =
    totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  function openCreateTaskForColumn(colStatus: ProkerTaskStatus) {
    if (isPaused || !access?.can_create_task) return;
    setNewTaskColumnStatus(colStatus);
    setNewTaskTitle('');
    setNewTaskDescription('');
    setNewTaskDueDate('');
    setNewTaskLink('');
    setNewTaskFile(null);
    setCreateModalError(null);
    if (canCreateAllDivisionsTask) {
      setNewTaskDivisionId('ALL_DIVISIONS');
    } else if (allowedCreateDivisions[0]) {
      setNewTaskDivisionId(allowedCreateDivisions[0].id);
    } else {
      setNewTaskDivisionId('');
    }
    setCreateTaskOpen(true);
  }

  function handleTaskFileChange(e: ChangeEvent<HTMLInputElement>) {
    setNewTaskFile(e.target.files?.[0] ?? null);
  }

  async function handleCreateTask() {
    if (!newTaskTitle.trim() || !newTaskDivisionId) {
      setCreateModalError('Nama tugas dan Divisi wajib diisi');
      return;
    }

    setCreateSubmitting(true);
    setCreateModalError(null);
    setFeedback(null);
    try {
      const imageUrls: string[] = [];
      if (newTaskFile) {
        try {
          imageUrls.push(await uploadMediaFile(newTaskFile, 'proker-tasks'));
        } catch (err) {
          setCreateModalError(
            err instanceof Error
              ? err.message
              : 'Gagal mengunggah lampiran tugas'
          );
          return;
        }
      }

      const isAllDiv = newTaskDivisionId === 'ALL_DIVISIONS';
      const res = await fetch(`/api/prokers/${prokerId}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: newTaskTitle.trim(),
          target_division_id: newTaskDivisionId,
          is_all_divisions: isAllDiv,
          description: newTaskDescription.trim() || null,
          due_date: newTaskDueDate || null,
          image_urls: imageUrls,
          external_links: newTaskLink.trim() ? [newTaskLink.trim()] : [],
          status: newTaskColumnStatus,
        }),
      });

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setCreateModalError(data.message ?? 'Gagal menambah task Kanban');
        return;
      }

      setCreateTaskOpen(false);
      setFeedback({
        type: 'success',
        text: 'Task baru berhasil ditambahkan ke papan Kanban.',
      });
      await loadDetail();
    } finally {
      setCreateSubmitting(false);
    }
  }

  async function handleAccToDone(task: ProkerTaskItem) {
    setFeedback(null);
    const pendingReq = task.status_requests.find(
      (r) => r.approval_status === 'PENDING'
    );

    const url = pendingReq
      ? `/api/prokers/${prokerId}/progress-requests/${pendingReq.id}/approve`
      : `/api/prokers/${prokerId}/tasks/${task.id}/status`;
    const method = pendingReq ? 'POST' : 'PATCH';

    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: pendingReq ? undefined : JSON.stringify({ status: 'Done' }),
    });

    const data = (await res.json()) as { message?: string };
    if (!res.ok) {
      setFeedback({
        type: 'error',
        text: data.message ?? 'Gagal menyetujui task ke status Done',
      });
      return;
    }

    setSelectedTask(null);
    setFeedback({
      type: 'success',
      text: 'Status task telah disetujui ke Done.',
    });
    await loadDetail();
  }

  async function handleToggleHideTask(task: ProkerTaskItem) {
    setFeedback(null);
    const res = await fetch(`/api/prokers/${prokerId}/tasks/${task.id}/hide`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ is_hidden: !task.is_hidden }),
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      setFeedback({
        type: 'error',
        text: data?.message ?? 'Gagal memperbarui visibilitas task',
      });
      return;
    }
    setSelectedTask(null);
    await loadDetail();
  }

  async function handleConfirmDeleteTask() {
    if (!selectedTask) return;
    setDeleteSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/prokers/${prokerId}/tasks/${selectedTask.id}`,
        {
          method: 'DELETE',
          credentials: 'include',
        }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as {
          message?: string;
        } | null;
        setFeedback({
          type: 'error',
          text: data?.message ?? 'Gagal menghapus task Kanban',
        });
        setDeleteConfirmOpen(false);
        return;
      }
      setDeleteConfirmOpen(false);
      setSelectedTask(null);
      setFeedback({
        type: 'success',
        text: 'Task Kanban telah dihapus.',
      });
      await loadDetail();
    } finally {
      setDeleteSubmitting(false);
    }
  }

  async function handleSubmitProgressRequest() {
    if (!selectedTask) return;
    if (progressDesc.trim().length < 3) {
      setProgressModalError('Deskripsi progres wajib diisi minimal 3 karakter');
      return;
    }

    setProgressSubmitting(true);
    setProgressModalError(null);
    setFeedback(null);
    try {
      const imageUrls: string[] = [];
      if (progressFile) {
        try {
          imageUrls.push(await uploadMediaFile(progressFile, 'proker-tasks'));
        } catch (err) {
          setProgressModalError(
            err instanceof Error
              ? err.message
              : 'Gagal mengunggah bukti progres tugas'
          );
          return;
        }
      }

      const res = await fetch(
        `/api/prokers/${prokerId}/tasks/${selectedTask.id}/progress-requests`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            target_status: targetStatus,
            progress_description: progressDesc.trim(),
            image_urls: imageUrls,
            external_links: progressLink.trim() ? [progressLink.trim()] : [],
          }),
        }
      );

      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setProgressModalError(
          data.message ?? 'Gagal mengirim pengajuan perubahan status'
        );
        return;
      }

      setProgressModalOpen(false);
      setSelectedTask(null);
      setProgressDesc('');
      setProgressLink('');
      setProgressFile(null);
      setFeedback({
        type: 'success',
        text: 'Pengajuan perubahan status task berhasil dikirim.',
      });
      await loadDetail();
    } finally {
      setProgressSubmitting(false);
    }
  }

  const latestSelectedReq = selectedTask?.status_requests[0] ?? null;
  const allSelectedImages = selectedTask
    ? Array.from(
        new Set([
          ...selectedTask.image_urls,
          ...(latestSelectedReq?.image_urls ?? []),
        ])
      )
    : [];
  const allSelectedLinks = selectedTask
    ? Array.from(
        new Set([
          ...selectedTask.external_links,
          ...(latestSelectedReq?.external_links ?? []),
        ])
      )
    : [];

  return (
    <div className="space-y-4">
      {/* Header 10B: < Daftar Proker · Judul · Rentang · Divisi Filter · Pill Biru */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/proker"
            prefetch={true}
            onMouseEnter={() => prefetchRouteData('/proker')}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#6B7280] hover:text-[#111827]"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
            <span>Daftar Proker</span>
          </Link>

          <h1 className="text-[20px] font-bold tracking-tight text-[#111827] sm:text-[22px]">
            {detail?.proker.name ?? 'Papan Kanban Program Kerja'}
          </h1>

          {detail?.proker.start_date || detail?.proker.end_date ? (
            <span className="text-[12px] text-[#6B7280]">
              {detail.proker.start_date ?? '—'} –{' '}
              {detail.proker.end_date ?? '—'}
            </span>
          ) : null}

          {canViewAllDivisionsKanban ? (
            <select
              aria-label="Filter Divisi Kanban"
              value={divisionFilter}
              onChange={(e) => setDivisionFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-[12px] font-medium text-[#111827] focus:border-[#2563EB] focus:outline-none"
            >
              <option value="ALL">Semua Divisi (Filter)</option>
              <option value="ALL_DIVISIONS">Tugas Semua Divisi</option>
              {(detail?.divisions ?? []).map((div) => (
                <option key={div.id} value={div.id}>
                  {div.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-[#EFF6FF] px-3 text-[12px] font-semibold text-[#2563EB]">
          {totalTasks} Task · {donePct}% Done
        </span>
      </div>

      {/* Toolbar 10B: Search Left + Detail | Filter | Sort Right */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div className="relative w-full sm:w-[260px]">
          <Search
            className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#9CA3AF]"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari jobdesk, divisi, atau peserta..."
            aria-label="Cari jobdesk, divisi, atau peserta"
            className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-8 text-[12px] text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#2563EB] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {detailHref ? (
            <Link
              href={detailHref}
              prefetch={true}
              onMouseEnter={() => prefetchRouteData(detailHref)}
              onFocus={() => prefetchRouteData(detailHref)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 text-[12px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
            >
              <Info className="h-3.5 w-3.5 text-[#4B5563]" strokeWidth={1.75} />
              <span>Detail</span>
            </Link>
          ) : null}

          <button
            type="button"
            onClick={() => setOnlyPendingAcc((prev) => !prev)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-semibold transition-colors ${
              onlyPendingAcc
                ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                : 'border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F8F9FA]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Filter</span>
          </button>

          <button
            type="button"
            onClick={() => setSortByDueDate((prev) => !prev)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-semibold transition-colors ${
              sortByDueDate
                ? 'border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]'
                : 'border-[#D1D5DB] bg-white text-[#111827] hover:bg-[#F8F9FA]'
            }`}
          >
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Sort</span>
          </button>
        </div>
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

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[340px] animate-pulse rounded-xl border border-[#E5E7EB] bg-[#F8F9FA]"
            />
          ))}
        </div>
      ) : detail && !canViewKanban ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-8 text-center">
          <p className="text-[14px] font-semibold text-[#111827]">
            Akses Papan Kanban Dibatasi
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            Role Proker Anda tidak memiliki izin untuk melihat papan Kanban program kerja ini.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {KANBAN_COLUMNS.map((col) => {
            const colTasks = visibleTasks.filter(
              (t) => t.status === col.status
            );
            return (
              <section
                key={col.status}
                className="flex flex-col rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3.5"
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${col.dotColor}`} />
                    <h2 className="text-[13px] font-semibold text-[#111827]">
                      {col.label}
                    </h2>
                    <span className="text-[12px] font-medium text-[#6B7280]">
                      {colTasks.length}
                    </span>
                  </div>

                  {!isPaused && access?.can_create_task ? (
                    <button
                      type="button"
                      onClick={() => openCreateTaskForColumn(col.status)}
                      aria-label={`Tambah task ke kolom ${col.label}`}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#6B7280] hover:bg-black/5 hover:text-[#111827]"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  ) : null}
                </div>

                <div className="space-y-3">
                  {colTasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-white/60 py-8 text-center text-[12px] text-[#9CA3AF]">
                      Belum ada task
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const hasPendingReq = task.status_requests.some(
                        (r) => r.approval_status === 'PENDING'
                      );
                      const reqCount = task.status_requests.length;
                      const fileCount =
                        task.image_urls.length +
                        (reqCount > 0
                          ? task.status_requests[0]!.image_urls.length
                          : 0);
                      const linkCount =
                        task.external_links.length +
                        (reqCount > 0
                          ? task.status_requests[0]!.external_links.length
                          : 0);

                      return (
                        <div
                          key={task.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedTask(task)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedTask(task);
                            }
                          }}
                          className={`flex w-full cursor-pointer flex-col gap-2.5 rounded-[12px] bg-white p-3.5 text-left transition-shadow hover:shadow-sm ${
                            hasPendingReq
                              ? 'border-2 border-[#2563EB]'
                              : 'border border-[#E5E7EB]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {task.division ? (
                                <span
                                  className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold"
                                  style={{
                                    backgroundColor: `${task.division.color}18`,
                                    color: task.division.color,
                                  }}
                                >
                                  {task.division.name}
                                </span>
                              ) : null}
                              {hasPendingReq ? (
                                <span className="inline-flex items-center rounded-md bg-[#FEE2E2] px-2 py-0.5 text-[11px] font-semibold text-[#DC2626]">
                                  Menunggu ACC Progres
                                </span>
                              ) : null}
                            </div>

                            {task.status === 'Done' ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D]">
                                <Check className="h-3 w-3" strokeWidth={2} />
                                <span>Selesai</span>
                              </span>
                            ) : task.is_hidden ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF]">
                                <EyeOff
                                  className="h-3 w-3"
                                  strokeWidth={1.75}
                                />
                                <span>Hidden</span>
                              </span>
                            ) : task.due_date ? (
                              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-[#6B7280]">
                                <Clock
                                  className="h-3 w-3 shrink-0"
                                  strokeWidth={1.75}
                                />
                                <span>{task.due_date}</span>
                              </span>
                            ) : null}
                          </div>

                          <div className="text-[14px] font-bold leading-snug text-[#111827]">
                            {task.title}
                          </div>

                          {task.description ? (
                            <p className="line-clamp-2 text-[12px] leading-relaxed text-[#6B7280]">
                              {task.description}
                            </p>
                          ) : null}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            {hasPendingReq &&
                            (task.is_all_divisions
                              ? access?.can_manage_all_divisions_task
                              : access?.can_approve_progress) &&
                            !isPaused ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleAccToDone(task);
                                }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1E242B] px-3 text-[12px] font-semibold text-white hover:bg-[#111827]"
                              >
                                <Check
                                  className="h-3.5 w-3.5"
                                  strokeWidth={2}
                                />
                                <span>Approve ke Done</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#6B7280]">
                                {fileCount} file · {linkCount} link
                              </span>
                            )}

                            <AvatarStack
                              members={[
                                {
                                  id: task.id,
                                  full_name: task.creator_name,
                                  initials: getInitials(task.creator_name),
                                },
                              ]}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* 15K Modal Tambah Task Kanban (Penugasan HANYA ke Divisi) */}
      <SoftModal
        open={createTaskOpen}
        title="Tambah Task Kanban"
        subtitle={
          detail
            ? `${detail.proker.name} · Kolom ${newTaskColumnStatus}`
            : undefined
        }
        icon={<Plus className="h-4 w-4" strokeWidth={2} />}
        iconTone="blue"
        onClose={() => setCreateTaskOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateTaskOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={createSubmitting}
              onClick={() => void handleCreateTask()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {createSubmitting ? 'Menyimpan...' : 'Simpan Task'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {createModalError ? (
            <div className="rounded-lg bg-[#FEF2F2] px-3.5 py-2 text-[12px] font-medium text-[#DC2626]">
              {createModalError}
            </div>
          ) : null}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-title"
              className="text-[13px] font-medium text-[#111827]"
            >
              Nama Tugas *
            </label>
            <input
              id="task-title"
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Contoh: Finalisasi Modul Flutter Workshop"
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-division"
              className="text-[13px] font-medium text-[#111827]"
            >
              Divisi *
            </label>
            <select
              id="task-division"
              value={newTaskDivisionId}
              onChange={(e) => setNewTaskDivisionId(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
            >
              {canCreateAllDivisionsTask ? (
                <option value="ALL_DIVISIONS">Semua Divisi</option>
              ) : null}
              {allowedCreateDivisions.map((div) => (
                <option key={div.id} value={div.id}>
                  {div.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-desc"
              className="text-[13px] font-medium text-[#111827]"
            >
              Deskripsi
            </label>
            <textarea
              id="task-desc"
              rows={3}
              value={newTaskDescription}
              onChange={(e) => setNewTaskDescription(e.target.value)}
              placeholder="Detail pekerjaan divisi..."
              className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-due"
              className="text-[13px] font-medium text-[#111827]"
            >
              Tenggat Waktu
            </label>
            <input
              id="task-due"
              type="date"
              value={newTaskDueDate}
              onChange={(e) => setNewTaskDueDate(e.target.value)}
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-link"
              className="text-[13px] font-medium text-[#111827]"
            >
              Link Referensi (Opsional)
            </label>
            <input
              id="task-link"
              type="url"
              value={newTaskLink}
              onChange={(e) => setNewTaskLink(e.target.value)}
              placeholder="https://..."
              className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="task-file"
              className="text-[13px] font-medium text-[#111827]"
            >
              Lampiran Gambar (Opsional)
            </label>
            <input
              id="task-file"
              type="file"
              accept="image/*"
              onChange={handleTaskFileChange}
              className="block w-full rounded-[10px] border border-dashed border-[#D1D5DB] bg-[#F8F9FA] p-2.5 text-[12px] text-[#4B5563]"
            />
          </div>
        </div>
      </SoftModal>

      {/* 15G Modal Detail Task Kanban */}
      <SoftModal
        open={
          Boolean(selectedTask) && !progressModalOpen && !deleteConfirmOpen
        }
        title="Detail Task Kanban"
        subtitle={detail?.proker.name}
        icon={<FileText className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="green"
        onClose={() => setSelectedTask(null)}
        leftFooter={
          selectedTask &&
          (selectedTask.is_all_divisions
            ? access?.can_manage_all_divisions_task
            : access?.can_hide_or_delete_task) &&
          !isPaused ? (
            <>
              <button
                type="button"
                onClick={() => void handleToggleHideTask(selectedTask)}
                aria-label={
                  selectedTask.is_hidden ? 'Tampilkan Task' : 'Hide Task'
                }
                title={selectedTask.is_hidden ? 'Tampilkan Task' : 'Hide Task'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white text-[#4B5563] hover:bg-[#F8F9FA]"
              >
                <EyeOff className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                aria-label="Hapus Task"
                title="Hapus Task"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2]"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </>
          ) : undefined
        }
        footer={
          selectedTask && !isPaused ? (
            <>
              {(selectedTask.is_all_divisions
                ? access?.can_submit_all_divisions_task
                : access?.can_submit_progress) ? (
                <button
                  type="button"
                  onClick={() => {
                    setTargetStatus(
                      selectedTask.status === 'Pending' ? 'On Progress' : 'Done'
                    );
                    setProgressTab('deskripsi');
                    setProgressModalError(null);
                    setProgressModalOpen(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3.5 text-[13px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Ajukan Status</span>
                </button>
              ) : null}

              {(selectedTask.is_all_divisions
                ? access?.can_manage_all_divisions_task
                : access?.can_approve_progress) &&
              selectedTask.status !== 'Done' ? (
                <button
                  type="button"
                  onClick={() => void handleAccToDone(selectedTask)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E242B] px-4 text-[13px] font-semibold text-white hover:bg-[#111827]"
                >
                  <span>ACC ke Done</span>
                </button>
              ) : null}
            </>
          ) : undefined
        }
      >
        {selectedTask ? (
          <div className="flex flex-col gap-4">
            {selectedTask.is_all_divisions &&
            !access?.can_submit_all_divisions_task &&
            !access?.can_manage_all_divisions_task ? (
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-[12px] font-medium text-[#475569]">
                Tugas Semua Divisi — Mode Reminder (View Only). Anda dapat memantau pengingat ini tanpa perlu mengajukan ACC.
              </div>
            ) : null}
            {/* Badges & Tenggat */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {selectedTask.division ? (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: `${selectedTask.division.color}18`,
                      color: selectedTask.division.color,
                    }}
                  >
                    {selectedTask.division.name}
                  </span>
                ) : null}
                <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309]">
                  {selectedTask.status}
                </span>
              </div>
              {selectedTask.due_date ? (
                <span className="text-[11px] text-[#6B7280]">
                  {selectedTask.due_date}
                </span>
              ) : null}
            </div>

            {/* 1. Informasi Utama */}
            <div className="space-y-2">
              <h3 className="text-[16px] font-bold text-[#111827]">
                {selectedTask.title}
              </h3>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3 text-[13px] leading-relaxed text-[#4B5563]">
                {selectedTask.description ??
                  'Tidak ada deskripsi tambahan untuk task ini.'}
              </div>
            </div>

            {/* 2. Lampiran Gambar, File & Tautan Referensi */}
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#111827]">
                Lampiran Gambar, File &amp; Tautan Referensi
              </div>
              {allSelectedImages.length === 0 &&
              allSelectedLinks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#E5E7EB] px-3 py-2.5 text-[12px] text-[#9CA3AF]">
                  Belum ada lampiran file atau tautan.
                </div>
              ) : (
                <div className="space-y-2">
                  {allSelectedImages.filter(isSafeUrlOrUploadPath).map((imgUrl) => (
                    <a
                      key={imgUrl}
                      href={imgUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white p-2 hover:bg-[#F8F9FA]"
                    >
                      <img
                        src={imgUrl}
                        alt="Lampiran task"
                        className="h-11 w-16 shrink-0 rounded-lg object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-semibold text-[#111827]">
                          {imgUrl.split('/').pop() ?? 'lampiran.webp'}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          Lampiran Foto · Klik preview
                        </div>
                      </div>
                    </a>
                  ))}
                  {allSelectedLinks.filter(isSafeUrlOrUploadPath).map((link) => (
                    <a
                      key={link}
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2.5 text-[12px] font-medium text-[#2563EB] hover:underline"
                    >
                      <span className="truncate">{link}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Panitia Pengaju & Penyetuju di Paling Bawah */}
            <div className="space-y-2 border-t border-[#F3F4F6] pt-3">
              <div className="text-[12px] font-semibold text-[#111827]">
                Panitia Pengaju &amp; Penyetuju
              </div>
              <div className="flex items-center gap-2.5 text-[12px] text-[#374151]">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#DB2777] text-[10px] font-bold text-white">
                  {getInitials(
                    latestSelectedReq?.requester_name ??
                      selectedTask.creator_name
                  )}
                </span>
                <span>
                  Pengaju:{' '}
                  {latestSelectedReq?.requester_name ??
                    selectedTask.creator_name}
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-[12px] text-[#374151]">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#2563EB] text-[10px] font-bold text-white">
                  {getInitials(
                    latestSelectedReq?.reviewer_name ??
                      selectedTask.creator_name
                  )}
                </span>
                <span>
                  ACC:{' '}
                  {latestSelectedReq?.reviewer_name ?? 'Menunggu Review'}
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </SoftModal>

      {/* 15B-A / 15B-B Modal Ajukan Perubahan Status (2 Tab Tanpa Kotak) */}
      <SoftModal
        open={progressModalOpen}
        title="Ajukan Perubahan Status"
        subtitle={selectedTask?.title}
        icon={<Send className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="blue"
        onClose={() => setProgressModalOpen(false)}
        tabs={PROGRESS_MODAL_TABS}
        activeTab={progressTab}
        onTabChange={setProgressTab}
        footer={
          <>
            <button
              type="button"
              onClick={() => setProgressModalOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={progressSubmitting}
              onClick={() => void handleSubmitProgressRequest()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#1E242B] px-5 text-[13px] font-semibold text-white hover:bg-[#111827] disabled:opacity-50"
            >
              {progressSubmitting ? 'Mengirim...' : 'Ajukan Progres'}
            </button>
          </>
        }
      >
        {progressModalError ? (
          <div className="mb-3 rounded-lg bg-[#FEF2F2] px-3.5 py-2 text-[12px] font-medium text-[#DC2626]">
            {progressModalError}
          </div>
        ) : null}
        {progressTab === 'deskripsi' ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prog-target-status"
                className="text-[13px] font-medium text-[#111827]"
              >
                Target Status *
              </label>
              <select
                id="prog-target-status"
                value={targetStatus}
                onChange={(e) =>
                  setTargetStatus(e.target.value as ProkerTaskStatus)
                }
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-[13px] text-[#111827]"
              >
                <option value="On Progress">On Progress</option>
                <option value="Done">Done</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prog-desc"
                className="text-[13px] font-medium text-[#111827]"
              >
                Deskripsi Progres *
              </label>
              <textarea
                id="prog-desc"
                rows={4}
                value={progressDesc}
                onChange={(e) => setProgressDesc(e.target.value)}
                placeholder="Jelaskan progres yang sudah dikerjakan..."
                className="w-full rounded-[10px] border border-[#D1D5DB] bg-white p-3 text-[13px] text-[#111827]"
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prog-file"
                className="text-[13px] font-medium text-[#111827]"
              >
                Upload Lampiran Bukti (Gambar)
              </label>
              <Dropzone
                id="prog-file"
                accept="image/*"
                title="Pilih atau seret gambar bukti progres"
                subtitle="Format PNG / JPG / WebP"
                selectedFileName={progressFile?.name ?? null}
                onFileSelect={setProgressFile}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="prog-link"
                className="text-[13px] font-medium text-[#111827]"
              >
                Tambah Link Bukti / Drive / Figma
              </label>
              <input
                id="prog-link"
                type="url"
                value={progressLink}
                onChange={(e) => setProgressLink(e.target.value)}
                placeholder="https://..."
                className="h-10 w-full rounded-[10px] border border-[#D1D5DB] bg-white px-3.5 text-[13px] text-[#111827]"
              />
            </div>
          </div>
        )}
      </SoftModal>

      {/* 15L Modal Konfirmasi Hapus Task */}
      <SoftModal
        open={deleteConfirmOpen}
        title="Yakin hapus task ini?"
        subtitle={selectedTask?.title}
        icon={<Trash2 className="h-4 w-4" strokeWidth={1.75} />}
        iconTone="red"
        onClose={() => setDeleteConfirmOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteConfirmOpen(false)}
              className="flex h-9 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-[13px] font-semibold text-[#374151]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deleteSubmitting}
              onClick={() => void handleConfirmDeleteTask()}
              className="flex h-9 items-center justify-center rounded-lg bg-[#DC2626] px-4 text-[13px] font-semibold text-white hover:bg-[#B91C1C]"
            >
              {deleteSubmitting ? 'Menghapus...' : 'Hapus Task'}
            </button>
          </>
        }
      >
        <p className="text-[13px] text-[#4B5563]">
          Task{' '}
          <span className="font-semibold text-[#111827]">
            {selectedTask?.title}
          </span>{' '}
          akan dihapus permanen dari papan Kanban.
        </p>
      </SoftModal>
    </div>
  );
}
