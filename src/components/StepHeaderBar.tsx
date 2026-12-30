import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  Camera,
  CheckCircle2,
  ChevronDown,
  Download,
  Package,
  Truck,
  User,
  X,
} from 'lucide-react';
import { useAndroidBackGuard } from '../hooks/useAndroidBackGuard';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export type WizardStep = 1 | 2 | 3 | 4 | 5 | 6;

export interface StepMeta {
  step: WizardStep;
  label: string;
  summary?: string;
  completed: boolean;
}

interface StepHeaderBarProps {
  steps: StepMeta[];
  currentStep: WizardStep;
  onSelectStep: (step: WizardStep) => void;
}

const STEP_ICONS: Record<
  WizardStep,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  1: User,
  2: Truck,
  3: Package,
  4: Banknote,
  5: Camera,
  6: Download,
};

export const StepHeaderBar: React.FC<StepHeaderBarProps> = ({
  steps,
  currentStep,
  onSelectStep,
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);

  useAndroidBackGuard(sheetOpen, () => setSheetOpen(false));
  useBodyScrollLock(sheetOpen);

  const activeMeta = steps.find((s) => s.step === currentStep) || steps[0];
  const ActiveIcon = STEP_ICONS[currentStep];

  return (
    <>
      {/* Mobile (< lg): One UI 9 Focus Block + 6-Segment Progress Bar (design.md Section 7.1) */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="theme-surface w-full select-none rounded-[26px] bg-[var(--color-oneui-surface)] p-4 text-left transition duration-200 active:scale-[0.98]"
        >
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-red-tint)] text-[var(--color-brand-red)]">
                <ActiveIcon className="h-5 w-5" strokeWidth={2} />
              </span>
              <div className="min-w-0">
                <div className="truncate text-[13px] font-bold text-[var(--color-ink-primary)]">
                  ขั้นตอนที่{' '}
                  <span className="font-mono tabular-nums text-[var(--color-brand-red)]">
                    {currentStep}
                  </span>{' '}
                  จาก <span className="font-mono tabular-nums">{steps.length}</span> ·{' '}
                  {activeMeta?.label}
                </div>
                {activeMeta?.summary && (
                  <div className="mt-0.5 truncate text-xs font-medium text-[var(--color-ink-secondary)]">
                    {activeMeta.summary}
                  </div>
                )}
              </div>
            </div>

            <span className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full bg-[var(--color-oneui-surface-alt)] px-3 py-1 text-xs font-semibold text-[var(--color-ink-secondary)]">
              <span>ดูทั้งหมด</span>
              <ChevronDown className="h-4 w-4" strokeWidth={2} />
            </span>
          </div>

          {/* 6-Segment Pill Progress Bar (4px) */}
          <div className="mt-3 grid grid-cols-6 gap-1.5">
            {steps.map((s) => (
              <div
                key={s.step}
                className={`h-1 rounded-full transition-colors duration-200 ${
                  s.step <= currentStep
                    ? 'bg-[var(--color-brand-red)]'
                    : 'bg-[var(--color-progress-track)]'
                }`}
              />
            ))}
          </div>
        </button>
      </div>

      {/* Desktop (lg+): One UI 9 Focus Block with 6 Borderless/Tint Tiles */}
      <nav
        aria-label="ขั้นตอนการทำงาน"
        className="theme-surface hidden rounded-[26px] bg-[var(--color-oneui-surface)] p-3 lg:block"
      >
        <ol className="grid grid-cols-6 gap-2">
          {steps.map((s) => {
            const Icon = STEP_ICONS[s.step];
            const isActive = s.step === currentStep;
            const isDone = s.completed && !isActive;

            return (
              <li key={s.step}>
                <button
                  type="button"
                  onClick={() => onSelectStep(s.step)}
                  className={`flex w-full select-none flex-col items-start rounded-[18px] px-3.5 py-2.5 text-left transition duration-200 active:scale-[0.97] ${
                    isActive
                      ? 'bg-[var(--color-brand-red-tint)] text-[var(--color-ink-primary)] ring-[1.5px] ring-[var(--color-brand-red)]'
                      : isDone
                        ? 'bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-primary)] hover:bg-[var(--color-oneui-press)]'
                        : 'bg-[var(--color-oneui-surface-alt)]/75 text-[var(--color-ink-secondary)] hover:bg-[var(--color-oneui-surface-alt)]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? 'text-[var(--color-brand-red)]'
                            : isDone
                              ? 'text-[var(--color-ink-primary)]'
                              : 'text-[var(--color-ink-muted)]'
                        }`}
                        strokeWidth={2}
                      />
                      <span className="truncate text-[13px] font-bold">{s.label}</span>
                    </div>
                    {isDone ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-[var(--color-success-ink)]"
                        strokeWidth={2}
                      />
                    ) : (
                      <span
                        className={`font-mono text-[11px] font-bold tabular-nums ${
                          isActive
                            ? 'text-[var(--color-brand-red)]'
                            : 'text-[var(--color-ink-muted)]'
                        }`}
                      >
                        {s.step}
                      </span>
                    )}
                  </div>

                  <div
                    className={`mt-1 w-full truncate text-[11px] font-medium ${
                      isActive
                        ? 'text-[var(--color-brand-red-on-tint)]'
                        : 'text-[var(--color-ink-secondary)]'
                    }`}
                  >
                    {s.summary || 'รอดำเนินการ'}
                  </div>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="mt-2.5 grid grid-cols-6 gap-2 px-1">
          {steps.map((s) => (
            <div
              key={s.step}
              className={`h-1 rounded-full transition-colors duration-200 ${
                s.step <= currentStep
                  ? 'bg-[var(--color-brand-red)]'
                  : 'bg-[var(--color-progress-track)]'
              }`}
            />
          ))}
        </div>
      </nav>

      {/* Mobile Step Overview Bottom Sheet */}
      {sheetOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--color-scrim)]"
            onClick={() => setSheetOpen(false)}
          >
            <div
              className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[26px] border-t border-[var(--color-oneui-rim)] bg-[var(--color-oneui-surface-elevated)] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 justify-center pt-3 pb-1">
                <div className="h-1 w-10 rounded-full bg-[var(--color-oneui-handle)]" />
              </div>

              <div className="flex shrink-0 items-center justify-between px-5 py-2.5">
                <h3 className="text-[16px] font-bold text-[var(--color-ink-primary)]">
                  ขั้นตอนทั้งหมด (6 ขั้น)
                </h3>
                <button
                  type="button"
                  onClick={() => setSheetOpen(false)}
                  aria-label="ปิด"
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-oneui-surface-alt)] text-[var(--color-ink-secondary)] active:scale-[0.97] active:bg-[var(--color-oneui-press)]"
                >
                  <X className="h-5 w-5" strokeWidth={2} />
                </button>
              </div>

              <div className="scroll-touch flex-1 space-y-2 px-4 pt-1 pb-safe">
                {steps.map((s) => {
                  const Icon = STEP_ICONS[s.step];
                  const isActive = s.step === currentStep;
                  const isDone = s.completed && !isActive;

                  return (
                    <button
                      key={s.step}
                      type="button"
                      onClick={() => {
                        setSheetOpen(false);
                        onSelectStep(s.step);
                      }}
                      className={`flex min-h-[58px] w-full select-none items-center justify-between gap-3 rounded-[20px] px-4 py-3 text-left transition duration-200 active:scale-[0.97] ${
                        isActive
                          ? 'bg-[var(--color-brand-red-tint)] ring-[1.5px] ring-[var(--color-brand-red)]'
                          : 'bg-[var(--color-oneui-surface-alt)] active:bg-[var(--color-oneui-press)]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                            isActive
                              ? 'bg-[var(--color-brand-red-solid)] text-white'
                              : isDone
                                ? 'bg-[var(--color-success-bg)] text-[var(--color-success-ink)]'
                                : 'bg-[var(--color-oneui-surface)] text-[var(--color-ink-secondary)]'
                          }`}
                        >
                          <Icon className="h-5 w-5" strokeWidth={2} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[15px] font-bold text-[var(--color-ink-primary)]">
                            <span className="font-mono text-xs tabular-nums text-[var(--color-ink-muted)]">
                              {s.step}.
                            </span>
                            <span className="truncate">{s.label}</span>
                          </div>
                          <div className="truncate text-[13px] text-[var(--color-ink-secondary)]">
                            {s.summary || 'รอดำเนินการ'}
                          </div>
                        </div>
                      </div>

                      {isDone ? (
                        <CheckCircle2
                          className="h-5 w-5 shrink-0 text-[var(--color-success-ink)]"
                          strokeWidth={2}
                        />
                      ) : isActive ? (
                        <span className="shrink-0 rounded-full bg-[var(--color-brand-red-solid)] px-2.5 py-1 text-[11px] font-semibold text-white">
                          กำลังทำ
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
