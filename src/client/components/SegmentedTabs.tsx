import type { ReactNode } from "react";

export interface TabOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedTabsProps<T extends string> {
  value: T;
  options: TabOption<T>[];
  onChange: (value: T) => void;
  fullWidth?: boolean;
}

export function SegmentedTabs<T extends string>({
  value,
  options,
  onChange,
  fullWidth = true,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      className={`${fullWidth ? "grid w-full" : "inline-grid"} gap-1 rounded-2xl p-1`}
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        backgroundColor: "var(--bg-subtle)",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className="flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs transition-all"
            style={{
              backgroundColor: active ? "var(--bg-card)" : "transparent",
              color: active ? "var(--text-primary)" : "var(--text-secondary)",
              fontWeight: active ? 600 : 500,
              boxShadow: active ? "var(--shadow-tab)" : "none",
              border: active ? "1px solid var(--border-subtle)" : "1px solid transparent",
            }}
          >
            {opt.icon}
            <span className="truncate">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
