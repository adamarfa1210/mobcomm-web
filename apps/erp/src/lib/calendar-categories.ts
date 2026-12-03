import type {
  CalendarCategoryColor,
  CalendarCategoryDto,
} from '@mobcomm/shared';

export interface CalendarCategoryColorStyle {
  value: CalendarCategoryColor;
  label: string;
  chipClass: string;
  badgeClass: string;
  dotColor: string;
}

export const CALENDAR_CATEGORY_COLOR_STYLES: Record<
  CalendarCategoryColor,
  CalendarCategoryColorStyle
> = {
  blue: {
    value: 'blue',
    label: 'Biru',
    chipClass: 'bg-[#EFF6FF] text-[#2563EB] hover:bg-[#DBEAFE]',
    badgeClass: 'bg-[#EFF6FF] text-[#2563EB]',
    dotColor: '#2563EB',
  },
  amber: {
    value: 'amber',
    label: 'Kuning',
    chipClass: 'bg-[#FEF3C7] text-[#B45309] hover:bg-[#FDE68A]',
    badgeClass: 'bg-[#FEF3C7] text-[#B45309]',
    dotColor: '#D97706',
  },
  green: {
    value: 'green',
    label: 'Hijau',
    chipClass: 'bg-[#ECFDF5] text-[#15803D] hover:bg-[#DCFCE7]',
    badgeClass: 'bg-[#ECFDF5] text-[#15803D]',
    dotColor: '#15803D',
  },
  purple: {
    value: 'purple',
    label: 'Ungu',
    chipClass: 'bg-[#F3E8FF] text-[#7C3AED] hover:bg-[#E9D5FF]',
    badgeClass: 'bg-[#F3E8FF] text-[#7C3AED]',
    dotColor: '#7C3AED',
  },
  red: {
    value: 'red',
    label: 'Merah',
    chipClass: 'bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2]',
    badgeClass: 'bg-[#FEF2F2] text-[#DC2626]',
    dotColor: '#DC2626',
  },
  teal: {
    value: 'teal',
    label: 'Toska',
    chipClass: 'bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]',
    badgeClass: 'bg-[#F0FDFA] text-[#0F766E]',
    dotColor: '#0F766E',
  },
  pink: {
    value: 'pink',
    label: 'Pink',
    chipClass: 'bg-[#FDF2F8] text-[#BE185D] hover:bg-[#FCE7F3]',
    badgeClass: 'bg-[#FDF2F8] text-[#BE185D]',
    dotColor: '#DB2777',
  },
  slate: {
    value: 'slate',
    label: 'Abu-abu',
    chipClass: 'bg-[#F3F4F6] text-[#374151] hover:bg-[#E5E7EB]',
    badgeClass: 'bg-[#F3F4F6] text-[#374151]',
    dotColor: '#4B5563',
  },
};

export const CALENDAR_CATEGORY_COLOR_OPTIONS: readonly CalendarCategoryColorStyle[] =
  Object.values(CALENDAR_CATEGORY_COLOR_STYLES);

const FALLBACK_HISTORICAL_STYLE = CALENDAR_CATEGORY_COLOR_STYLES.slate;

export function getCalendarCategoryColorStyle(
  color: string | null | undefined
): CalendarCategoryColorStyle {
  if (color && color in CALENDAR_CATEGORY_COLOR_STYLES) {
    return CALENDAR_CATEGORY_COLOR_STYLES[color as CalendarCategoryColor];
  }
  return CALENDAR_CATEGORY_COLOR_STYLES.blue;
}

export function resolveCategoryStyleByName(
  categoryName: string | null | undefined,
  categories: readonly CalendarCategoryDto[]
): CalendarCategoryColorStyle {
  const normalized = (categoryName ?? '').trim().toLowerCase();
  if (!normalized) return FALLBACK_HISTORICAL_STYLE;
  const matched = categories.find(
    (cat) => cat.name.trim().toLowerCase() === normalized
  );
  if (!matched) {
    return FALLBACK_HISTORICAL_STYLE;
  }
  return getCalendarCategoryColorStyle(matched.color);
}
