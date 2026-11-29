'use client';

export interface AvatarPreviewItem {
  id: string;
  full_name: string;
  initials?: string;
}

export interface AvatarStackProps {
  members: readonly AvatarPreviewItem[];
  totalCount?: number;
  showRemainingText?: boolean;
}

const AVATAR_PALETTE = [
  'bg-[#E07A16] text-white',
  'bg-[#0D9488] text-white',
  'bg-[#2563EB] text-white',
  'bg-[#7C3AED] text-white',
  'bg-[#059669] text-white',
] as const;

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AS';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

export function AvatarStack({
  members,
  totalCount,
  showRemainingText = false,
}: AvatarStackProps) {
  const visible = members.slice(0, 3);
  const total = totalCount ?? members.length;
  const remaining = Math.max(0, total - visible.length);

  if (visible.length === 0 && total === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-2">
      <div className="flex -space-x-1.5">
        {visible.map((m, idx) => (
          <span
            key={m.id}
            title={m.full_name}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[10px] font-bold ${
              AVATAR_PALETTE[idx % AVATAR_PALETTE.length]
            }`}
          >
            {m.initials ?? getInitials(m.full_name)}
          </span>
        ))}
      </div>
      {showRemainingText && total > 0 ? (
        <span className="text-[11px] font-medium text-[#6B7280]">
          {remaining > 0 ? `+${remaining} peserta` : `${total} peserta`}
        </span>
      ) : null}
    </div>
  );
}
