"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  HelpCircle,
  Play,
  RotateCcw,
  Sparkles,
  X,
  Puzzle,
  ShoppingBasket,
  ListOrdered,
  Video,
  Hand,
  Image as ImageIcon,
  Layers,
  Link2,
  CheckCircle2,
  MousePointerClick,
} from "lucide-react";
import {
  CurriculumStepIcon,
  CurriculumStepSpec,
  curBtnPrimary,
  curBtnSecondary,
  getGameTypeTheme,
} from "./curriculumTheme";

export type ReactionMood = "smile" | "frown" | "celebrate";

/**
 * Expressive kid-friendly smiley / pouty ("mặt mếu") / celebration face SVG.
 * Inspired by the center's reference demo (.answer-face) so non-reading children
 * get immediate, warm, unmistakable emotional feedback on every interaction.
 */
export function ReactionFace({
  mood,
  size = 44,
  animated = true,
  className = "",
}: {
  mood: ReactionMood;
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const anim = !animated
    ? ""
    : mood === "frown"
      ? "animate-cur-wiggle"
      : "animate-cur-pop";

  if (mood === "frown") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 56 56"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${anim} ${className}`}
      >
        <circle cx="28" cy="28" r="25" fill="#FFE7B6" stroke="#A76620" strokeWidth="3" />
        {/* Rosy soft cheeks */}
        <ellipse cx="14.5" cy="31.5" rx="4" ry="2.4" fill="#F4AE7A" opacity="0.55" />
        <ellipse cx="41.5" cy="31.5" rx="4" ry="2.4" fill="#F4AE7A" opacity="0.55" />
        {/* Gentle worried brows */}
        <path
          d="M15 21.5C17 19.5 19.8 18.8 22 19.3"
          stroke="#452E15"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M41 21.5C39 19.5 36.2 18.8 34 19.3"
          stroke="#452E15"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Eyes */}
        <circle cx="20" cy="26" r="3" fill="#452E15" />
        <circle cx="36" cy="26" r="3" fill="#452E15" />
        <circle cx="19" cy="25" r="1" fill="#FFF" />
        <circle cx="35" cy="25" r="1" fill="#FFF" />
        {/* Cute small teardrop for unmistakable "mặt mếu" */}
        <path
          d="M41.5 29.5C41.5 29.5 44 32.8 44 34.4C44 35.8 42.9 36.8 41.5 36.8C40.1 36.8 39 35.8 39 34.4C39 32.8 41.5 29.5 41.5 29.5Z"
          fill="#67B7F7"
          stroke="#2A75B3"
          strokeWidth="1.2"
        />
        {/* Pouty / frown mouth */}
        <path
          d="M20 39.5C22.4 34.8 33.6 34.8 36 39.5"
          stroke="#452E15"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (mood === "celebrate") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${anim} ${className}`}
      >
        {/* Sparkles */}
        <path
          d="M10 12L11.8 15.8L15.6 17.6L11.8 19.4L10 23.2L8.2 19.4L4.4 17.6L8.2 15.8L10 12Z"
          fill="#F59E0B"
        />
        <path
          d="M54 9L55.5 12.2L58.7 13.7L55.5 15.2L54 18.4L52.5 15.2L49.3 13.7L52.5 12.2L54 9Z"
          fill="#10B981"
        />
        <circle cx="55" cy="49" r="3" fill="#3B82F6" opacity="0.8" />
        {/* Face */}
        <circle cx="32" cy="34" r="24" fill="#FFDC78" stroke="#126048" strokeWidth="3" />
        <ellipse cx="18.5" cy="37" rx="4.5" ry="2.6" fill="#FB923C" opacity="0.45" />
        <ellipse cx="45.5" cy="37" rx="4.5" ry="2.6" fill="#FB923C" opacity="0.45" />
        {/* Joyful curved laughing eyes */}
        <path
          d="M19.5 30C21 26.8 25 26.8 26.5 30"
          stroke="#452E15"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M37.5 30C39 26.8 43 26.8 44.5 30"
          stroke="#452E15"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {/* Big beaming open smile */}
        <path
          d="M21 38.5C23.4 46.5 40.6 46.5 43 38.5Z"
          fill="#452E15"
          stroke="#452E15"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M26.5 43.2C28.5 41.2 35.5 41.2 37.5 43.2C35.2 45 28.8 45 26.5 43.2Z"
          fill="#F87171"
        />
      </svg>
    );
  }

  // Default: bright warm smiley face ("mặt cười")
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 56 56"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${anim} ${className}`}
    >
      <circle cx="28" cy="28" r="25" fill="#FFDC78" stroke="#258767" strokeWidth="3" />
      {/* Rosy cheeks */}
      <ellipse cx="14.5" cy="31.5" rx="4.2" ry="2.5" fill="#F97316" opacity="0.4" />
      <ellipse cx="41.5" cy="31.5" rx="4.2" ry="2.5" fill="#F97316" opacity="0.4" />
      {/* Happy bright eyes */}
      <circle cx="20" cy="23.5" r="3.2" fill="#452E15" />
      <circle cx="36" cy="23.5" r="3.2" fill="#452E15" />
      <circle cx="19" cy="22.3" r="1.1" fill="#FFF" />
      <circle cx="35" cy="22.3" r="1.1" fill="#FFF" />
      {/* Warm confident smile */}
      <path
        d="M18.5 33.5C21.2 40.2 34.8 40.2 37.5 33.5"
        stroke="#452E15"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Unmistakable icon for flipping a flashcard open or folding/flipping it back ("Lật thẻ" / "Úp thẻ").
 * Designed so children who cannot read yet immediately recognize the card-turn gesture.
 */
export function FlipCardIcon({
  flipped,
  size = 26,
}: {
  flipped: boolean;
  size?: number;
}) {
  if (flipped) {
    // Fold / Flip back icon (curved arrow returning card face-down)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="5"
          y="7"
          width="14"
          height="18"
          rx="3"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="2.2"
        />
        <path
          d="M27 17C27 11.8 22.8 8 17.5 8H15"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M18.5 4.8L14.3 8.1L18.5 11.4"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 14H14.5M9.5 18H13"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Flip open icon (card turning forward with curved flip arrow & play cue)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="4"
        y="7"
        width="15"
        height="18"
        rx="3"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path d="M10 13L15 16L10 19V13Z" fill="currentColor" />
      <path
        d="M18 24.5C23.2 24.5 27.5 20.6 27.5 15.2C27.5 11.2 25 8.5 21.5 7.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M23.5 11.8L21 7.2L25.8 6.4"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Universal standard screen expand / compress icon ("Phóng to" / "Thu nhỏ").
 * Uses clear 4-corner outward/inward arrows recognized globally even without text.
 */
export function ZoomToggleIcon({
  zoomed,
  size = 20,
}: {
  zoomed: boolean;
  size?: number;
}) {
  if (zoomed) {
    // Collapse / Minimize (arrows pointing inward)
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <polyline points="4 14 10 14 10 20" />
        <polyline points="20 10 14 10 14 4" />
        <line x1="14" y1="10" x2="21" y2="3" />
        <line x1="3" y1="21" x2="10" y2="14" />
      </svg>
    );
  }
  // Expand / Fullscreen (arrows pointing outward)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <polyline points="15 3 21 3 21 9" />
      <polyline points="9 21 3 21 3 15" />
      <line x1="21" y1="3" x2="14" y2="10" />
      <line x1="3" y1="21" x2="10" y2="14" />
    </svg>
  );
}

/** Expressive status feedback banner with Smiley / Frown face */
export function ReactionBanner({
  mood,
  title,
  subtitle,
  animKey,
}: {
  mood: ReactionMood;
  title: string;
  subtitle?: string;
  animKey?: string | number;
}) {
  const styles =
    mood === "frown"
      ? "border-[#a76620] bg-[#fff0ce] text-[#794208]"
      : "border-[#258767] bg-[#e1f7ea] text-[#126048]";

  return (
    <div
      key={animKey}
      role="status"
      aria-live="polite"
      className={`flex items-center gap-3.5 rounded-[18px] border-2 px-4 py-3 shadow-sm ${styles}`}
    >
      <ReactionFace mood={mood} size={44} />
      <div className="min-w-0 flex-1">
        <p className="text-base font-black leading-snug">{title}</p>
        {subtitle && (
          <p className="mt-0.5 text-sm font-semibold opacity-90">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

/** Transient floating pop-in smiley/frown encouragement pill */
export function ReactionToast({
  mood,
  message,
  eventKey,
}: {
  mood: ReactionMood;
  message: string;
  eventKey: string;
}) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!eventKey) return;
    const t = setTimeout(() => setDismissed(true), 2200);
    return () => clearTimeout(t);
  }, [eventKey]);

  if (!eventKey || dismissed) return null;

  const isFrown = mood === "frown";
  return (
    <div
      aria-hidden="true"
      key={eventKey}
      className={`pointer-events-none fixed bottom-6 left-1/2 z-50 flex items-center gap-3 rounded-full border-2 px-5 py-2.5 shadow-xl animate-cur-toast ${
        isFrown
          ? "border-[#a76620] bg-[#fff0ce] text-[#794208]"
          : "border-[#258767] bg-[#e1f7ea] text-[#126048]"
      }`}
    >
      <ReactionFace mood={mood} size={38} animated={false} />
      <span className="text-base font-black tracking-tight">{message}</span>
    </div>
  );
}

/** Renders a clean icon for visual step tiles */
function StepGlyph({ icon }: { icon: CurriculumStepIcon }) {
  const cls = "h-6 w-6";
  switch (icon) {
    case "tap":
      return <MousePointerClick className={`${cls} text-[#125a9f]`} />;
    case "video":
      return <Play className={`${cls} fill-[#125a9f] text-[#125a9f]`} />;
    case "hand":
      return <Hand className={`${cls} text-[#d97706]`} />;
    case "pair":
      return <Link2 className={`${cls} text-[#14654e]`} />;
    case "choose":
      return <CheckCircle2 className={`${cls} text-[#126048]`} />;
    case "card":
      return <ImageIcon className={`${cls} text-[#125a9f]`} />;
    case "puzzle":
      return <Puzzle className={`${cls} text-[#543a9a]`} />;
    case "basket":
      return <ShoppingBasket className={`${cls} text-[#9a3412]`} />;
    case "order":
      return <ListOrdered className={`${cls} text-[#3730a3]`} />;
    case "camera":
      return <Video className={`${cls} text-[#156176]`} />;
    case "flip":
      return <Layers className={`${cls} text-[#943e62]`} />;
  }
}

/** Circular medallion icon for each game_type (used in activity headers & lesson cards) */
export function ActivityMedallion({
  gameType,
  size = "md",
}: {
  gameType: string;
  size?: "sm" | "md" | "lg";
}) {
  const dim =
    size === "lg"
      ? "h-24 w-24 border-[3px]"
      : size === "sm"
        ? "h-12 w-12 border-2"
        : "h-14 w-14 border-2";
  const iconSize = size === "lg" ? 42 : size === "sm" ? 22 : 26;

  const renderIcon = () => {
    switch (gameType) {
      case "FlipCardViewer":
        return <Layers size={iconSize} className="text-[#12599f]" />;
      case "LineMatchingGame":
        return <Link2 size={iconSize} className="text-[#14654e]" />;
      case "ChoiceQuizGame":
        return <CheckCircle2 size={iconSize} className="text-[#895209]" />;
      case "JigsawPuzzleGame":
        return <Puzzle size={iconSize} className="text-[#543a9a]" />;
      case "BucketDropGame":
        return <ShoppingBasket size={iconSize} className="text-[#9a3412]" />;
      case "MemoryCardGame":
        return <Sparkles size={iconSize} className="text-[#943e62]" />;
      case "SequenceOrderGame":
        return <ListOrdered size={iconSize} className="text-[#3730a3]" />;
      case "VideoPracticeRecorder":
        return <Video size={iconSize} className="text-[#156176]" />;
      default:
        return <Play size={iconSize} className="text-[#12599f]" />;
    }
  };

  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full border-white bg-white shadow-[0_4px_12px_rgba(16,52,88,0.12)] ${dim}`}
    >
      {renderIcon()}
    </div>
  );
}

/** Visual 2-to-3 step instruction strip shown at the top of the activity stage (like the demo!) */
export function ActivityStepStrip({
  steps,
  activeStep,
}: {
  steps: CurriculumStepSpec[];
  activeStep?: number;
}) {
  return (
    <div
      aria-hidden="true"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-[#e4eef7] pb-4 sm:gap-4"
    >
      {steps.map((step, idx) => {
        const highlighted = activeStep === idx;
        return (
          <React.Fragment key={step.label}>
            <div className="flex flex-col items-center gap-1.5">
              <div
                className={`flex h-12 w-14 items-center justify-center rounded-[14px] border-2 transition-all ${
                  highlighted
                    ? "border-[#125a9f] bg-[#e5f1ff] animate-cur-guide-active"
                    : "border-[#d8e6f4] bg-[#f4f9fe]"
                }`}
              >
                <StepGlyph icon={step.icon} />
              </div>
              <span className="text-xs font-extrabold text-[#103458]">
                {step.label}
              </span>
            </div>
            {idx < steps.length - 1 && (
              <ChevronRight
                size={18}
                className="mb-4 shrink-0 text-[#7ea3c7]"
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/**
 * "? Xem cách làm" button & guided visual step modal modeled after the reference demo.
 */
export function ActivityGuideTrigger({
  gameType,
  instruction,
}: {
  gameType: string;
  instruction?: string;
}) {
  const [open, setOpen] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [runId, setRunId] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const theme = getGameTypeTheme(gameType);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.showModal();
    const interval = setInterval(() => {
      setStepIdx((prev) => (prev + 1) % theme.steps.length);
    }, 1500);
    return () => clearInterval(interval);
  }, [open, runId, theme.steps.length]);

  const close = () => {
    dialogRef.current?.close();
    setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setStepIdx(0);
          setOpen(true);
        }}
        aria-label="Xem cách làm"
        className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[13px] border-2 border-[#c8d9e9] bg-white px-3.5 py-2 text-sm font-extrabold text-[#103458] shadow-[0_3px_0_#d5e5f3] transition-colors hover:border-[#8cb5de] hover:bg-[#f2f8ff] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#15478b]"
      >
        <HelpCircle size={18} className="shrink-0 text-[#125a9f]" />
        <span className="hidden sm:inline">Xem cách làm</span>
      </button>

      {open && (
        <dialog
          ref={dialogRef}
          onCancel={() => setOpen(false)}
          onClose={() => setOpen(false)}
          aria-label="Xem cách làm"
          className="fixed inset-0 m-auto w-[min(92vw,540px)] rounded-[22px] border-2 border-[#c8d9e9] bg-white p-5 text-[#103458] shadow-2xl backdrop:bg-[#0d2944]/70 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3 pb-4">
            <h3 className="text-xl font-black text-[#103458]">Xem cách làm</h3>
            <button
              type="button"
              onClick={close}
              aria-label="Đóng hướng dẫn"
              className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#c8d9e9] bg-white text-[#103458] hover:bg-[#f2f8ff]"
            >
              <X size={20} />
            </button>
          </div>

          <div className="space-y-4 rounded-[18px] border border-[#dce9f6] bg-[#f4f9fe] p-5">
            <ActivityStepStrip steps={theme.steps} activeStep={stepIdx} />
            <p className="text-center text-sm font-extrabold text-[#125a9f]">
              Bước {stepIdx + 1}: {theme.steps[stepIdx]?.hint}
            </p>
            {instruction && (
              <p className="whitespace-pre-line rounded-xl bg-white/90 px-3.5 py-2.5 text-center text-sm font-semibold text-[#3d526a]">
                {instruction}
              </p>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setStepIdx(0);
                setRunId((n) => n + 1);
              }}
              className={curBtnSecondary}
            >
              <RotateCcw size={17} />
              <span>Xem lại</span>
            </button>
            <button
              type="button"
              autoFocus
              onClick={close}
              className={curBtnPrimary}
            >
              <Check size={18} />
              <span>Em làm thử</span>
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}

/** Numbered progress pills (1..N) that turn emerald green with a checkmark when done */
export function MiniProgressPills({
  items,
}: {
  items: Array<{ id: string; done: boolean; current?: boolean }>;
}) {
  if (!items.length) return null;
  return (
    <div
      aria-hidden="true"
      className="flex flex-wrap items-center gap-1.5"
    >
      {items.map((item, idx) => (
        <span
          key={item.id}
          className={`flex h-7 min-w-7 items-center justify-center rounded-[8px] border px-1.5 text-xs font-black transition-all ${
            item.done
              ? "border-[#126048] bg-[#126048] text-white"
              : item.current
                ? "border-[#125a9f] bg-[#125a9f] text-white shadow-sm"
                : "border-[#c8d9e9] bg-white text-[#3d526a]"
          }`}
        >
          {item.done ? <Check size={14} strokeWidth={3} /> : idx + 1}
        </span>
      ))}
    </div>
  );
}
