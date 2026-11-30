'use client';

export interface UnderlineTabItem {
  id: string;
  label: string;
}

export interface UnderlineTabsProps {
  tabs: readonly UnderlineTabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onTabHover?: (tabId: string) => void;
}

export function UnderlineTabs({
  tabs,
  activeTab,
  onTabChange,
  onTabHover,
}: UnderlineTabsProps) {
  return (
    <div className="overflow-x-auto overflow-y-hidden border-b border-[#E5E7EB] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <nav className="flex items-center gap-5 sm:gap-6" aria-label="Tabs">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              onMouseEnter={() => onTabHover?.(tab.id)}
              onFocus={() => onTabHover?.(tab.id)}
              onClick={() => onTabChange(tab.id)}
              className={`shrink-0 border-b-2 pb-2.5 text-[13px] whitespace-nowrap transition-colors ${
                isActive
                  ? 'border-[#111827] font-semibold text-[#111827]'
                  : 'border-transparent font-normal text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
