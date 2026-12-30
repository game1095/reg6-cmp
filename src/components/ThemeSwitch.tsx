import React from 'react';
import { Moon, Sun } from 'lucide-react';
import type { ThemeTransitionOrigin } from '../hooks/useTheme';

interface ThemeSwitchProps {
  isDark: boolean;
  onToggle: (origin?: ThemeTransitionOrigin) => void;
}

/**
 * Samsung One UI 9 Icon-Only Theme Switch (Light / Dark).
 * 48px accessible touch height, capsule pill track, sliding thumb, zero text labels.
 */
export const ThemeSwitch: React.FC<ThemeSwitchProps> = ({ isDark, onToggle }) => {
  const label = isDark ? 'เปิดโหมดสว่าง' : 'เปิดโหมดมืด';

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    onToggle({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={label}
      title={label}
      onClick={handleClick}
      className="inline-flex min-h-[48px] shrink-0 select-none items-center justify-center rounded-full transition-transform duration-200 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-red)]"
    >
      <span
        className="theme-surface relative inline-flex h-9 w-[64px] items-center rounded-full border border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface)] p-1 shadow-xs"
      >
        {/* Sliding Circular Thumb */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1 h-7 w-7 rounded-full bg-[var(--color-segment-active-bg)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isDark ? 'translate-x-[28px]' : 'translate-x-0'
          }`}
        />

        {/* Light Mode Icon Slot */}
        <span className="relative z-10 flex h-7 w-7 items-center justify-center">
          <Sun
            className={`h-4 w-4 transition-[color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              !isDark
                ? 'rotate-0 text-[var(--color-segment-active-ink)]'
                : '-rotate-90 text-[var(--color-ink-muted)]'
            }`}
            strokeWidth={2}
          />
        </span>

        {/* Dark Mode Icon Slot */}
        <span className="relative z-10 flex h-7 w-7 items-center justify-center">
          <Moon
            className={`h-4 w-4 transition-[color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isDark
                ? 'rotate-0 text-[var(--color-segment-active-ink)]'
                : 'rotate-90 text-[var(--color-ink-muted)]'
            }`}
            strokeWidth={2}
          />
        </span>
      </span>
    </button>
  );
};
