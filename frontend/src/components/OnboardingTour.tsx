import { useEffect, useLayoutEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Sparkles } from "lucide-react";

export interface TourStep {
  id: string;
  selector: string;
  title: string;
  description: string;
  mobileTab?: "goals" | "calendar" | "coach";
  preferredPlacement?: "right" | "left" | "bottom" | "top";
}

export const WORKSPACE_TOUR_STEPS: TourStep[] = [
  {
    id: "goals",
    selector: '[data-tour="goals-section"]',
    title: "1. Set 3 to 5 Main Goals",
    description:
      "Focus your 12-week plan on 3 to 5 clear goals, each with a small backup step for busy days. Click 'Add goal' to create one.",
    mobileTab: "goals",
    preferredPlacement: "right",
  },
  {
    id: "support",
    selector: '[data-tour="support-section"]',
    title: "2. Everyday Tasks & To-Dos",
    description:
      "Keep errands, admin, and routine chores here so they stay separate from your goal progress. Drag any task right onto your calendar.",
    mobileTab: "goals",
    preferredPlacement: "right",
  },
  {
    id: "calendar",
    selector: '[data-tour="calendar-section"]',
    title: "3. Plan Your Day in Time Blocks",
    description:
      "Click and drag on any empty space to block time, drag edges to resize, or click 'Plan B' when tired to switch to an easier backup step.",
    mobileTab: "calendar",
    preferredPlacement: "left",
  },
  {
    id: "coach",
    selector: '[data-tour="coach-section"]',
    title: "4. Weekly Progress & AI Helper",
    description:
      "See your weekly completion score (aiming for 80%) and planned vs. done hours, or ask the read-only AI Helper for tips.",
    mobileTab: "coach",
    preferredPlacement: "left",
  },
  {
    id: "review",
    selector: '[data-tour="review-section"]',
    title: "5. Weekly Review & Share Link",
    description:
      "Wrap up each week with a quick 5-step review, or copy a private link to share your goal progress with a friend.",
    mobileTab: "calendar",
    preferredPlacement: "bottom",
  },
];

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface OnboardingTourProps {
  open: boolean;
  steps?: TourStep[];
  onSwitchMobileTab?: (tab: "goals" | "calendar" | "coach") => void;
  onSkip: () => void;
  onFinish: () => void;
}

export function OnboardingTour({
  open,
  steps = WORKSPACE_TOUR_STEPS,
  onSwitchMobileTab,
  onSkip,
  onFinish,
}: OnboardingTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<RectBox | null>(null);
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  }));

  const currentStep = steps[stepIndex];

  useEffect(() => {
    if (!open) {
      setStepIndex(0);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onSkip();
      else if (e.key === "ArrowRight") {
        if (stepIndex < steps.length - 1) setStepIndex((i) => i + 1);
        else onFinish();
      } else if (e.key === "ArrowLeft" && stepIndex > 0) {
        setStepIndex((i) => i - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, stepIndex, steps.length, onSkip, onFinish]);

  useEffect(() => {
    if (!open || !currentStep) return;
    if (window.innerWidth < 1024 && currentStep.mobileTab && onSwitchMobileTab) {
      onSwitchMobileTab(currentStep.mobileTab);
    }
  }, [open, currentStep, onSwitchMobileTab]);

  useLayoutEffect(() => {
    if (!open || !currentStep) {
      setTargetRect(null);
      return;
    }

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      const el = document.querySelector(currentStep.selector) as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return;
      }
      el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        setTargetRect(null);
        return;
      }
      const pad = 6;
      setTargetRect({
        top: Math.max(4, r.top - pad),
        left: Math.max(4, r.left - pad),
        width: Math.min(window.innerWidth - 8, r.width + pad * 2),
        height: Math.min(window.innerHeight - 8, r.height + pad * 2),
      });
    };

    const timer = window.setTimeout(measure, 60);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, currentStep]);

  if (!open || !currentStep) return null;

  const isLast = stepIndex === steps.length - 1;
  const cardWidth = Math.min(340, viewport.w - 24);
  const cardEstHeight = 220;

  let cardTop = Math.max(16, viewport.h / 2 - cardEstHeight / 2);
  let cardLeft = Math.max(12, viewport.w / 2 - cardWidth / 2);

  if (targetRect) {
    const gap = 14;
    const pref = currentStep.preferredPlacement || "bottom";
    if (pref === "right" && targetRect.left + targetRect.width + gap + cardWidth <= viewport.w - 12) {
      cardLeft = targetRect.left + targetRect.width + gap;
      cardTop = Math.min(viewport.h - cardEstHeight - 16, Math.max(16, targetRect.top + 16));
    } else if (pref === "left" && targetRect.left - gap - cardWidth >= 12) {
      cardLeft = targetRect.left - gap - cardWidth;
      cardTop = Math.min(viewport.h - cardEstHeight - 16, Math.max(16, targetRect.top + 16));
    } else if (targetRect.top + targetRect.height + gap + cardEstHeight <= viewport.h - 12) {
      cardTop = targetRect.top + targetRect.height + gap;
      cardLeft = Math.min(
        viewport.w - cardWidth - 12,
        Math.max(12, targetRect.left + targetRect.width / 2 - cardWidth / 2)
      );
    } else if (targetRect.top - gap - cardEstHeight >= 12) {
      cardTop = targetRect.top - gap - cardEstHeight;
      cardLeft = Math.min(
        viewport.w - cardWidth - 12,
        Math.max(12, targetRect.left + targetRect.width / 2 - cardWidth / 2)
      );
    } else {
      cardTop = Math.max(16, viewport.h - cardEstHeight - 72);
      cardLeft = Math.max(12, viewport.w / 2 - cardWidth / 2);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SPARK Workspace Tour"
      className="fixed inset-0 z-50"
    >
      {/* Dimmed backdrop with spotlight cutout */}
      {targetRect ? (
        <>
          <svg className="fixed inset-0 w-full h-full pointer-events-auto">
            <defs>
              <mask id="spark-tour-spotlight-mask">
                <rect x="0" y="0" width="100%" height="100%" fill="white" />
                <rect
                  x={targetRect.left}
                  y={targetRect.top}
                  width={targetRect.width}
                  height={targetRect.height}
                  rx="12"
                  fill="black"
                />
              </mask>
            </defs>
            <rect
              x="0"
              y="0"
              width="100%"
              height="100%"
              fill="rgba(15, 23, 42, 0.58)"
              mask="url(#spark-tour-spotlight-mask)"
            />
          </svg>
          <div
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
            }}
            className="fixed rounded-lg ring-2 ring-spark-accent shadow-[0_0_0_4px_rgba(15,118,110,0.22)] pointer-events-none transition-all duration-200"
          />
        </>
      ) : (
        <div className="fixed inset-0 bg-slate-950/60" />
      )}

      {/* Floating Tour Card */}
      <div
        style={{ top: cardTop, left: cardLeft, width: cardWidth }}
        className="fixed rounded-2xl border border-spark-border bg-spark-canvas text-spark-ink shadow-2xl p-5 space-y-3.5 transition-all duration-200"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-spark-accent">
            <Sparkles className="h-3.5 w-3.5" />
            Step {stepIndex + 1} of {steps.length}
          </span>
        </div>

        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold text-spark-ink">
            {currentStep.title}
          </h3>
          <p className="text-xs text-spark-muted leading-relaxed">{currentStep.description}</p>
        </div>

        {/* Step dots */}
        <div className="flex items-center gap-1.5 pt-0.5">
          {steps.map((s, i) => (
            <span
              key={s.id}
              className={`h-1.5 rounded-full transition-all ${
                i === stepIndex ? "w-5 bg-spark-accent" : "w-1.5 bg-spark-border"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-semibold text-spark-muted hover:text-spark-ink"
          >
            Skip tour
          </button>

          <div className="flex items-center gap-2">
            {stepIndex > 0 && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => i - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-spark-border px-2.5 py-1.5 text-xs font-semibold text-spark-ink hover:bg-spark-subtle"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (isLast) onFinish();
                else setStepIndex((i) => i + 1);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-spark-ink hover:opacity-90 text-spark-canvas px-3.5 py-1.5 text-xs font-medium"
            >
              {isLast ? "Finish" : "Next"}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
