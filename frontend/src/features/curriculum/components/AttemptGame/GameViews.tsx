"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  GripVertical,
  Link2,
  Lock,
  Play,
  ShoppingBasket,
} from "lucide-react";
import {
  AttemptEvent,
  AttemptFeedback,
  AttemptTask,
  CurriculumAttempt,
} from "@/domain/entities/Curriculum";
import { CountingPrompt, LearningItemRenderer } from "./LearningItemRenderer";
import { taskDone } from "./useCurriculumAttempt";
import {
  curBtnPrimary,
  curBtnSecondary,
  curBtnSuccess,
} from "../curriculumTheme";
import {
  FlipCardIcon,
  MiniProgressPills,
  ReactionFace,
} from "../CurriculumVisuals";

export type Answer = AttemptFeedback & { eventId: string; taskId: string };
export type Send = (
  task: AttemptTask,
  input: Omit<AttemptEvent, "eventId" | "taskId">,
) => Promise<AttemptFeedback | undefined>;
export interface GameProps {
  attempt: CurriculumAttempt;
  tasks: AttemptTask[];
  busy: boolean;
  send: Send;
}

/** Shared button class exported for sibling curriculum views */
export const button = curBtnSecondary;

const latest = (a: CurriculumAttempt, id: string) =>
  a.answers.filter((r) => r.taskId === id).at(-1);

/** Mouse drag, touch drag and keyboard tap-to-place share one target action. */
export function TransferButton({
  label,
  disabled,
  onSelect,
  onDrop,
  onDragBegin,
  dragValue,
  className = "",
  children,
}: {
  label: string;
  disabled: boolean;
  onSelect: () => void;
  onDrop: (id: string) => void;
  onDragBegin?: () => void;
  dragValue?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const gesture = useRef<{ x: number; y: number; dragged: boolean } | null>(
    null,
  );
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      draggable={!disabled}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", label);
        if (dragValue) {
          e.dataTransfer.setData("application/vietsign-transfer", dragValue);
        }
        (onDragBegin || onSelect)();
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "touch") {
          gesture.current = { x: e.clientX, y: e.clientY, dragged: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }}
      onPointerMove={(e) => {
        if (
          gesture.current &&
          Math.hypot(
            e.clientX - gesture.current.x,
            e.clientY - gesture.current.y,
          ) > 8
        ) {
          gesture.current.dragged = true;
        }
      }}
      onPointerCancel={() => {
        gesture.current = null;
      }}
      onPointerUp={(e) => {
        const g = gesture.current;
        if (g?.dragged) {
          const target = document
            .elementFromPoint(e.clientX, e.clientY)
            ?.closest<HTMLElement>("[data-drop-id]");
          if (target?.dataset.dropId) onDrop(target.dataset.dropId);
          e.preventDefault();
        }
      }}
      onClick={() => {
        if (!gesture.current?.dragged) onSelect();
        gesture.current = null;
      }}
      className={`${curBtnSecondary} touch-none ${className}`}
    >
      {children || label}
    </button>
  );
}

/**
 * Activity: FlipCardViewer ("Lật thẻ")
 * - Pure universal flip-open / flip-back icon button so non-reading children
 *   immediately understand how to flip and fold cards.
 * - Keeps <h3> as a direct child of <article> with accessible "· ✓ Đã xem" suffix.
 */
export function FlipCards({ attempt, tasks, busy, send }: GameProps) {
  const [open, setOpen] = useState<Set<string>>(new Set());

  const toggleCard = (t: AttemptTask) => {
    if (busy) return;
    const opening = !open.has(t.id);
    setOpen((prev) => {
      const next = new Set(prev);
      if (opening) next.add(t.id);
      else next.delete(t.id);
      return next;
    });
    if (opening && !taskDone(attempt, t) && !t.sample?.missing) {
      void send(t, { action: "view" });
    }
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {tasks.map((t) => {
        const isOpen = open.has(t.id);
        const done = taskDone(attempt, t);
        const cardTitle = t.label || t.id;
        return (
          <article
            key={t.id}
            className={`flex flex-col justify-between gap-3 rounded-[20px] border-2 p-4 transition-all ${
              isOpen
                ? "border-[#125a9f] bg-[#f4f9ff] ring-4 ring-[#d9ecff] shadow-[0_6px_0_#c6dff8]"
                : done
                  ? "border-[#258767] bg-[#f3fbf7] shadow-[0_4px_0_#bde6d4]"
                  : "border-[#c8d9e9] bg-white shadow-[0_4px_0_#d5e5f3] hover:-translate-y-0.5 hover:border-[#8cb5de]"
            }`}
          >
            {/* Direct child <h3> preserves heading.locator('..') contract */}
            <h3 className="flex items-center justify-between gap-2 text-lg font-black text-[#103458]">
              <span className="truncate">{cardTitle}</span>
              {done && <span className="sr-only"> · ✓ Đã xem</span>}
              <span
                aria-hidden="true"
                className="flex shrink-0 items-center gap-1.5"
              >
                {done && <ReactionFace mood="smile" size={26} animated={false} />}
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full ${
                    done
                      ? "bg-[#126048] text-white"
                      : "bg-[#e5f1ff] text-[#125a9f]"
                  }`}
                >
                  {done ? (
                    <Check size={16} strokeWidth={3} />
                  ) : (
                    <Play size={14} className="ml-0.5 fill-current" />
                  )}
                </span>
              </span>
            </h3>

            <div className="flex-1">
              {isOpen ? (
                <LearningItemRenderer value={t.sample || t.prompt} />
              ) : (
                <div
                  onClick={() => toggleCard(t)}
                  className="cursor-pointer rounded-[14px] transition-transform active:scale-[0.99]"
                >
                  <LearningItemRenderer value={t.prompt} />
                </div>
              )}
            </div>

            {/* Universal icon-based Flip / Fold button (Lật thẻ / Úp thẻ) */}
            <button
              type="button"
              disabled={busy}
              aria-label={isOpen ? "Úp thẻ" : `Lật thẻ ${cardTitle}`}
              aria-pressed={isOpen}
              title={isOpen ? "Úp thẻ" : `Lật thẻ ${cardTitle}`}
              onClick={() => toggleCard(t)}
              className={`w-full ${isOpen ? curBtnSecondary : curBtnPrimary}`}
            >
              <FlipCardIcon flipped={isOpen} size={28} />
            </button>
          </article>
        );
      })}
    </div>
  );
}

/**
 * Activity: LineMatchingGame & JigsawPuzzleGame ("Nối cặp" / "Ghép mảnh")
 * - Demo-style hint banner with Smiley/Frown feedback
 * - Connector dots on inner card edges + smooth emerald Bezier curves
 */
export function MatchingBoard({ attempt, tasks, busy, send }: GameProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [wrongPair, setWrongPair] = useState<{
    leftId: string;
    rightId: string;
    seq: number;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const left = useRef<Record<string, HTMLElement | null>>({});
  const right = useRef<Record<string, HTMLElement | null>>({});
  const [lines, setLines] = useState<Array<{ key: string; d: string }>>([]);

  const puzzle = attempt.config.game_type === "JigsawPuzzleGame";
  const options = tasks[0]?.options || [];
  const solved = tasks.filter((t) => taskDone(attempt, t));
  const selectedTask = tasks.find((t) => t.id === selected);
  const matches = solved.map((t) => ({
    task: t,
    answer: attempt.answers.filter((a) => a.taskId === t.id && a.correct).at(-1),
  }));
  const used = new Set(matches.flatMap((m) => m.answer?.choiceIds || []));
  const key = matches
    .map((m) => `${m.task.id}:${m.answer?.choiceIds?.[0]}`)
    .join("|");
  const allMatched = tasks.length > 0 && solved.length === tasks.length;

  useLayoutEffect(() => {
    const container = box.current;
    if (!container || puzzle) return;
    const update = () => {
      const outer = container.getBoundingClientRect();
      setLines(
        tasks.flatMap((t) => {
          const answer = attempt.answers
            .filter((a) => a.taskId === t.id && a.correct)
            .at(-1);
          const target = answer?.choiceIds?.[0];
          if (!target) return [];
          const l = left.current[t.id]?.getBoundingClientRect();
          const r = right.current[target]?.getBoundingClientRect();
          if (!l || !r) return [];
          const x1 = l.right - outer.left;
          const y1 = l.top + l.height / 2 - outer.top;
          const x2 = r.left - outer.left;
          const y2 = r.top + r.height / 2 - outer.top;
          const cx = (x1 + x2) / 2;
          return [
            {
              key: t.id,
              d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
            },
          ];
        }),
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, puzzle]);

  const connect = async (t: AttemptTask, id: string) => {
    const result = await send(t, { choiceIds: [id] });
    if (result) {
      if (result.correct === false) {
        setWrongPair((prev) => ({
          leftId: t.id,
          rightId: id,
          seq: (prev?.seq || 0) + 1,
        }));
      } else {
        setWrongPair(null);
      }
      setSelected(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Dynamic visual hint bar with Smiley / Frown feedback */}
      <div
        className={`flex items-center justify-center gap-2.5 rounded-[14px] border-2 px-4 py-2.5 text-center text-sm font-extrabold ${
          allMatched
            ? "border-[#258767] bg-[#e1f7ea] text-[#126048]"
            : wrongPair
              ? "border-[#a76620] bg-[#fff0ce] text-[#794208]"
              : selectedTask
                ? "border-[#125a9f] bg-[#e5f1ff] text-[#103458]"
                : "border-[#dce9f6] bg-[#f4f9fe] text-[#3d526a]"
        }`}
      >
        {allMatched ? (
          <>
            <ReactionFace mood="smile" size={30} />
            <span>Đúng rồi! Đã ghép đủ {solved.length}/{tasks.length} cặp!</span>
          </>
        ) : wrongPair ? (
          <>
            <ReactionFace key={wrongPair.seq} mood="frown" size={30} />
            <span>Chưa khớp rồi! Hãy chọn thử cặp khác nhé.</span>
          </>
        ) : selectedTask ? (
          <span>
            ☝ Đang chọn <strong>{selectedTask.label || selectedTask.id}</strong>{" "}
            — hãy chạm vào thẻ bên phải để nối!
          </span>
        ) : (
          <span>
            ☝{" "}
            {puzzle
              ? "Chọn hoặc kéo một mảnh hình sang mảnh từ tương ứng. Ghép sai, mảnh vẫn ở vị trí cũ."
              : "Chọn một thẻ bên trái rồi chọn thẻ tương ứng bên phải."}
          </span>
        )}
      </div>

      {/* Column headers matching demo */}
      <div className="grid grid-cols-2 gap-x-5 md:gap-x-14">
        <div className="flex items-center justify-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#125a9f] text-xs font-black text-white">
            1
          </span>
          <span className="text-sm font-black text-[#103458]">Chọn thẻ</span>
        </div>
        <div className="flex items-center justify-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#125a9f] text-xs font-black text-white">
            2
          </span>
          <span className="text-sm font-black text-[#103458]">
            {puzzle ? "Ghép mảnh" : "Nối cặp"}
          </span>
        </div>
      </div>

      <div
        ref={box}
        className="relative grid grid-cols-2 gap-x-5 gap-y-4 md:gap-x-14"
      >
        {!puzzle && (
          <svg
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            aria-hidden="true"
          >
            {lines.map((l) => (
              <path
                key={l.key}
                d={l.d}
                fill="none"
                stroke="#258767"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            ))}
          </svg>
        )}

        {/* Left Column */}
        <div className="space-y-3">
          {tasks.map((t) => {
            const isDone = taskDone(attempt, t);
            const isSelected = selected === t.id;
            const isWrong = wrongPair?.leftId === t.id && !isDone;
            return (
              <article
                ref={(el) => {
                  left.current[t.id] = el;
                }}
                key={t.id}
                className={`relative space-y-2.5 border-2 p-3 transition-all ${
                  puzzle ? "rounded-l-[24px] rounded-r-xl border-dashed" : "rounded-[18px]"
                } ${
                  isSelected
                    ? "border-[#125a9f] bg-[#e5f1ff] ring-4 ring-[#cce5ff]"
                    : isDone
                      ? "border-[#258767] bg-[#e1f7ea]"
                      : isWrong
                        ? "border-[#a76620] bg-[#fff0ce]"
                        : "border-[#c8d9e9] bg-white shadow-[0_3px_0_#d5e5f3]"
                }`}
              >
                {/* Connector dot on right edge */}
                {puzzle ? (
                  <span
                    aria-hidden="true"
                    className={`absolute -right-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full border-2 border-dashed ${
                      isDone
                        ? "border-[#258767] bg-[#e1f7ea]"
                        : "border-[#9bb8d6] bg-white"
                    }`}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className={`absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-white transition-all ${
                      isDone
                        ? "bg-[#126048]"
                        : isSelected
                          ? "bg-[#125a9f] ring-4 ring-[#a9d1f7]"
                          : "bg-[#8cb5de]"
                    }`}
                  />
                )}

                <LearningItemRenderer value={t.prompt} compact />

                {puzzle && isDone && (
                  <p className="flex items-center gap-2 rounded-xl bg-[#c9f0db] px-3 py-2 text-sm font-black text-[#126048]">
                    <ReactionFace mood="smile" size={24} animated={false} />
                    <span>
                      ✓ Hai mảnh đã ghép:{" "}
                      {options.find(
                        (o) =>
                          o.id ===
                          matches.find((m) => m.task.id === t.id)?.answer
                            ?.choiceIds?.[0],
                      )?.presentation.content || t.label}
                    </span>
                  </p>
                )}

                <TransferButton
                  label={`Chọn vế trái ${t.label || t.id}`}
                  dragValue={t.id}
                  disabled={busy || isDone}
                  onDragBegin={() => {}}
                  onSelect={() => {
                    setWrongPair(null);
                    setSelected(t.id);
                  }}
                  onDrop={(id) => {
                    void connect(t, id);
                  }}
                  className={`w-full ${
                    isSelected
                      ? "!border-[#0f4d8a] !bg-[#125a9f] !text-white"
                      : isDone
                        ? "!border-[#258767] !bg-[#d1f3e0] !text-[#126048] !opacity-100"
                        : ""
                  }`}
                >
                  {isDone ? (
                    <>
                      <ReactionFace mood="smile" size={24} animated={false} />
                      <span>✓ Đã ghép</span>
                    </>
                  ) : isSelected ? (
                    <span>Đang chọn…</span>
                  ) : (
                    <span>Chọn / kéo mảnh</span>
                  )}
                </TransferButton>
              </article>
            );
          })}
        </div>

        {/* Right Column */}
        <div className="space-y-3">
          {options.map((o) => {
            const isUsed = used.has(o.id);
            const isWrong = wrongPair?.rightId === o.id && !isUsed;
            const readyToConnect = Boolean(selectedTask) && !isUsed;
            return (
              <article
                ref={(el) => {
                  right.current[o.id] = el;
                }}
                key={o.id}
                data-drop-id={o.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const source =
                    tasks.find(
                      (t) =>
                        t.id ===
                        e.dataTransfer.getData("application/vietsign-transfer"),
                    ) || selectedTask;
                  if (source && !isUsed && !taskDone(attempt, source)) {
                    void connect(source, o.id);
                  }
                }}
                className={`relative space-y-2.5 border-2 p-3 transition-all ${
                  puzzle ? "rounded-l-xl rounded-r-[24px] border-dashed" : "rounded-[18px]"
                } ${
                  isUsed
                    ? "border-[#258767] bg-[#e1f7ea]"
                    : isWrong
                      ? "border-[#a76620] bg-[#fff0ce]"
                      : readyToConnect
                        ? "border-[#4b8bc9] bg-[#f4f9ff] shadow-[0_3px_0_#cce5ff]"
                        : "border-[#c8d9e9] bg-white shadow-[0_3px_0_#d5e5f3]"
                }`}
              >
                {!puzzle && (
                  <span
                    aria-hidden="true"
                    className={`absolute -left-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full border-2 border-white transition-all ${
                      isUsed
                        ? "bg-[#126048]"
                        : readyToConnect
                          ? "bg-[#125a9f] ring-4 ring-[#a9d1f7]"
                          : "bg-[#8cb5de]"
                    }`}
                  />
                )}

                <LearningItemRenderer value={o.presentation} compact />

                <button
                  type="button"
                  disabled={busy || isUsed}
                  aria-disabled={!selectedTask || busy || isUsed}
                  onClick={() => {
                    if (selectedTask) void connect(selectedTask, o.id);
                  }}
                  aria-label={`Ghép với ${
                    o.presentation.label || o.presentation.content || "thẻ phải"
                  }`}
                  className={`w-full ${
                    isUsed
                      ? `${curBtnSuccess} !opacity-100`
                      : readyToConnect
                        ? curBtnPrimary
                        : curBtnSecondary
                  }`}
                >
                  {isUsed ? (
                    <>
                      <ReactionFace mood="smile" size={24} animated={false} />
                      <span>✓ Hai mảnh đã ghép</span>
                    </>
                  ) : isWrong ? (
                    <>
                      <ReactionFace
                        key={wrongPair?.seq}
                        mood="frown"
                        size={24}
                      />
                      <span>Thử lại</span>
                    </>
                  ) : (
                    <>
                      <Link2 size={17} aria-hidden="true" />
                      <span>{readyToConnect ? "Nối" : "Ghép vào đây"}</span>
                    </>
                  )}
                </button>
              </article>
            );
          })}
        </div>
      </div>

      {solved.length > 0 && (
        <p role="status" className="text-center text-sm font-extrabold text-[#126048]">
          Đã ghép đúng {solved.length}/{tasks.length} cặp.
        </p>
      )}
    </div>
  );
}

/** Multi-step task wrapper with tactile prev/next navigation */
export function TaskSteps({
  attempt,
  tasks,
  busy,
  children,
}: GameProps & {
  children: (task: AttemptTask, index: number) => React.ReactNode;
}) {
  const [index, setIndex] = useState(() => {
    const n = tasks.findIndex((t) => !taskDone(attempt, t));
    return n < 0 ? 0 : n;
  });
  const current = tasks[index];

  return (
    <div className="space-y-5">
      {tasks.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-black text-[#103458]">
            Mục {index + 1}/{tasks.length}
          </p>
          <MiniProgressPills
            items={tasks.map((t, idx) => ({
              id: t.id,
              done: taskDone(attempt, t),
              current: idx === index,
            }))}
          />
        </div>
      )}

      {children(current, index)}

      {tasks.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button
            type="button"
            className={curBtnSecondary}
            disabled={busy || index === 0}
            onClick={() => setIndex((i) => i - 1)}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            <span className="sr-only">← </span>
            <span>Mục trước</span>
          </button>
          {index < tasks.length - 1 && (
            <button
              type="button"
              className={curBtnPrimary}
              disabled={busy || !taskDone(attempt, current)}
              onClick={() => setIndex((i) => i + 1)}
            >
              <span>Mục tiếp theo</span>
              <span className="sr-only"> →</span>
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Activity: ChoiceQuizGame ("Chọn ký hiệu" / "Chọn hình" / "Chọn chữ")
 * - Demo-inspired numbered step cues + inline Smiley / Frown faces right inside option cards!
 */
export function QuizTask({
  attempt,
  task,
  busy,
  send,
}: Omit<GameProps, "tasks"> & { task: AttemptTask }) {
  const [selected, setSelected] = useState<string | null>(null);
  const last = latest(attempt, task.id);
  const done = taskDone(attempt, task);
  const counted = [
    ...new Set(
      attempt.answers
        .filter((a) => a.taskId === task.id)
        .flatMap((a) => a.countedIds || []),
    ),
  ];
  const hint = last?.correct === false && !done;
  const ready = !task.requireCount || counted.length === task.prompt.count;

  return (
    <div className="space-y-6">
      {/* Step 1: Prompt */}
      <div className="space-y-3">
        <div className="flex items-center justify-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#125a9f] text-xs font-black text-white">
            1
          </span>
          <span className="text-sm font-black text-[#103458]">Xem thẻ</span>
        </div>

        <div className="mx-auto max-w-xl rounded-[20px] border-2 border-[#dce9f6] bg-[#f4f9fe] p-4">
          {task.prompt.type === "counting" && !task.prompt.missing ? (
            <CountingPrompt
              value={task.prompt}
              countedIds={counted}
              onCount={(id) => {
                void send(task, { action: "count", objectId: id });
              }}
              disabled={busy || done}
            />
          ) : (
            <LearningItemRenderer
              value={task.prompt}
              hint={hint}
              replayToken={hint ? last?.tries || 0 : 0}
            />
          )}
        </div>
      </div>

      {/* Step 2: Options */}
      <fieldset disabled={busy || done || !ready} className="space-y-3">
        <legend className="mx-auto mb-3 flex items-center justify-center gap-2 text-sm font-black text-[#103458]">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#125a9f] text-xs font-black text-white">
            2
          </span>
          <span>
            {ready
              ? "Chọn đáp án phù hợp"
              : "Đếm đủ các vật trước khi chọn đáp án"}
          </span>
        </legend>

        <div
          className={`grid gap-4 ${
            (task.options?.length || 0) === 2
              ? "sm:grid-cols-2"
              : "sm:grid-cols-2 md:grid-cols-3"
          }`}
        >
          {task.options?.map((o) => {
            const isCorrectOpt = Boolean(
              last?.correctOptionIds?.includes(o.id) ||
                (last?.correct === true && last?.choiceIds?.includes(o.id)),
            );
            const isWrongOpt = Boolean(
              last?.correct === false && last?.choiceIds?.includes(o.id),
            );
            const isSelected = selected === o.id;

            return (
              <article
                key={o.id}
                className={`flex flex-col justify-between gap-3 rounded-[20px] border-2 p-3.5 transition-all ${
                  isCorrectOpt
                    ? "border-[#258767] bg-[#e1f7ea] shadow-[0_4px_0_#b6e6cd]"
                    : isWrongOpt
                      ? "border-[#a76620] bg-[#fff0ce] shadow-[0_4px_0_#edd09a]"
                      : isSelected
                        ? "border-[#125a9f] bg-[#e8f3ff] ring-4 ring-[#d4e9ff] shadow-[0_4px_0_#bddaf7]"
                        : "border-[#c8d9e9] bg-white shadow-[0_4px_0_#d5e5f3] hover:border-[#8cb5de]"
                }`}
              >
                <LearningItemRenderer
                  value={o.presentation}
                  hint={hint && last?.choiceIds?.includes(o.id)}
                  replayToken={
                    hint && last?.choiceIds?.includes(o.id)
                      ? last.tries || 0
                      : 0
                  }
                />

                <button
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`Chọn đáp án ${
                    o.presentation.label || o.presentation.content || o.id
                  }`}
                  onClick={() => setSelected(o.id)}
                  className={`flex min-h-13 w-full items-center justify-center gap-2.5 rounded-[13px] border-2 px-3 py-2 font-black transition-all focus-visible:outline-3 focus-visible:outline-[#15478b] ${
                    isCorrectOpt
                      ? "border-[#258767] bg-white/90 text-[#126048]"
                      : isWrongOpt
                        ? "border-[#a76620] bg-white/90 text-[#794208]"
                        : isSelected
                          ? "border-[#0f4d8a] bg-[#125a9f] text-white shadow-[inset_0_-3px_0_#0b3e72]"
                          : "border-[#c8d9e9] bg-[#f4f9fe] text-[#103458] hover:border-[#125a9f] hover:bg-[#e5f1ff]"
                  }`}
                >
                  {isCorrectOpt ? (
                    <>
                      <ReactionFace mood="smile" size={34} />
                      <span className="text-sm">✓ Đáp án đúng</span>
                    </>
                  ) : isWrongOpt ? (
                    <>
                      <ReactionFace
                        key={last?.eventId}
                        mood="frown"
                        size={34}
                      />
                      <span className="text-sm">Thử lại nhé</span>
                    </>
                  ) : isSelected ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#125a9f]"
                      >
                        <Check size={16} strokeWidth={3} />
                      </span>
                      <span className="text-sm">Đã chọn</span>
                    </>
                  ) : (
                    <>
                      <span
                        aria-hidden="true"
                        className="h-7 w-7 rounded-full border-2 border-[#8cb5de] bg-white"
                      />
                      <span className="sr-only">Chọn thẻ này</span>
                    </>
                  )}
                </button>
              </article>
            );
          })}
        </div>
      </fieldset>

      {!done && (
        <button
          type="button"
          className={`${curBtnPrimary} w-full py-3.5 text-base`}
          disabled={busy || !selected || !ready}
          onClick={() => {
            if (selected) void send(task, { choiceIds: [selected] });
          }}
        >
          Kiểm tra đáp án
        </button>
      )}

      {last?.remainingTries !== undefined &&
        last.remainingTries !== null &&
        !done && (
          <p className="text-center text-sm font-extrabold text-[#794208]">
            Còn {last.remainingTries} lần chọn.
          </p>
        )}

      {last?.exhausted && (
        <p
          role="status"
          className="rounded-xl border border-[#f3d47c] bg-[#fff0ce] px-4 py-2.5 text-center text-sm font-bold text-[#794208]"
        >
          Đã hết lượt chọn. Hãy xem đáp án được đánh dấu rồi tiếp tục.
        </p>
      )}
    </div>
  );
}

/**
 * Activity: SequenceOrderGame ("Sắp xếp theo thứ tự")
 */
export function SequenceTask({
  attempt,
  task,
  busy,
  send,
}: Omit<GameProps, "tasks"> & { task: AttemptTask }) {
  const answers = attempt.answers.filter((a) => a.taskId === task.id);
  const last = answers.at(-1);
  const locked = {
    ...task.fixedOptions,
    ...(task.keepCorrect
      ? Object.assign({}, ...answers.map((a) => a.lockedOptions || {}))
      : {}),
  } as Record<number, string>;

  const draftKey = `curriculum:g2:draft:${attempt.attemptId}:${task.id}`;
  const [slots, setSlots] = useState<Array<string | null>>(() => {
    let draft: Array<string | null> = [];
    try {
      const value = JSON.parse(sessionStorage.getItem(draftKey) || "[]");
      if (
        Array.isArray(value) &&
        value.length === task.options?.length &&
        value.every(
          (id) => id === null || task.options?.some((o) => o.id === id),
        ) &&
        new Set(value.filter(Boolean)).size === value.filter(Boolean).length
      ) {
        draft = value;
      }
    } catch {}
    return (
      task.options?.map(
        (_, i) => locked[i] || draft[i] || last?.choiceIds?.[i] || null,
      ) || []
    );
  });
  const [selected, setSelected] = useState<string | null>(null);
  const done = taskDone(attempt, task);

  const place = (id: string, index?: number) => {
    if (busy || done) return;
    setSlots((prev) => {
      const next = prev.map((old, i) => locked[i] || old);
      const target = index ?? next.findIndex((v) => v === null);
      if (target < 0 || locked[target] || next.includes(id)) return next;
      next[target] = id;
      return next;
    });
    setSelected(null);
  };

  const options = task.options || [];

  useEffect(() => {
    if (done) sessionStorage.removeItem(draftKey);
    else sessionStorage.setItem(draftKey, JSON.stringify(slots));
  }, [draftKey, done, slots]);

  return (
    <div className="space-y-5">
      <div className="mx-auto max-w-xl rounded-[18px] border-2 border-[#dce9f6] bg-[#f4f9fe] p-4">
        <LearningItemRenderer value={task.prompt} />
      </div>

      <p className="text-center text-sm font-extrabold text-[#3d526a]">
        ☝ Chọn hoặc kéo thẻ vào ô trống. Các ô có khóa sẽ được giữ lại.
      </p>

      {/* Target slots */}
      <div className="flex flex-wrap items-end justify-center gap-3 rounded-[20px] border-2 border-[#dce9f6] bg-[#f8fbff] p-4">
        {slots.map((id, index) => {
          const isLocked = Boolean(locked[index]);
          return (
            <div
              key={index}
              style={
                task.staircase
                  ? { paddingBottom: Math.min(index * 7, 63) }
                  : undefined
              }
            >
              <div
                data-drop-id={String(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dragged = e.dataTransfer.getData(
                    "application/vietsign-option",
                  );
                  if (dragged) place(dragged, index);
                  else if (selected) place(selected, index);
                }}
                className={`min-w-28 space-y-2 rounded-[16px] border-2 border-dashed p-2.5 transition-all ${
                  isLocked
                    ? "border-[#258767] bg-[#e1f7ea]"
                    : id
                      ? "border-[#125a9f] bg-[#e5f1ff]"
                      : "border-[#9bb8d6] bg-white"
                }`}
              >
                {id && (
                  <LearningItemRenderer
                    value={options.find((o) => o.id === id)!.presentation}
                    compact
                  />
                )}
                <button
                  type="button"
                  aria-label={`Ô ${index + 1}${isLocked ? " cố định" : ""}`}
                  disabled={busy || done || isLocked}
                  onClick={() => {
                    if (selected) place(selected, index);
                    else
                      setSlots((v) =>
                        v.map((value, i) => (i === index ? null : value)),
                      );
                  }}
                  className={`${curBtnSecondary} w-full !min-h-11 !px-3 !text-xs`}
                >
                  {isLocked && <Lock size={14} className="text-[#126048]" />}
                  <span>
                    Ô {index + 1}
                    {id && !isLocked ? " · Lấy thẻ ra" : ""}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Draggable/tappable option tray */}
      <div className="flex flex-wrap justify-center gap-3">
        {options
          .filter((o) => !slots.includes(o.id))
          .map((o) => (
            <div
              key={o.id}
              draggable={!busy && !done}
              onDragStart={(e) => {
                e.dataTransfer.setData("application/vietsign-option", o.id);
                setSelected(o.id);
              }}
              className={`space-y-2 rounded-[18px] border-2 bg-white p-2.5 shadow-[0_3px_0_#d5e5f3] transition-all ${
                selected === o.id
                  ? "border-[#125a9f] ring-4 ring-[#cce5ff]"
                  : "border-[#c8d9e9]"
              }`}
            >
              <LearningItemRenderer value={o.presentation} compact />
              <TransferButton
                label={`Chọn thẻ ${
                  o.presentation.label || o.presentation.content
                }`}
                disabled={busy || done}
                onDragBegin={() => setSelected(o.id)}
                onSelect={() => {
                  setSelected(o.id);
                  place(o.id);
                }}
                onDrop={(slot) => place(o.id, Number(slot))}
                className="w-full !text-xs"
              >
                Chọn thẻ {o.presentation.label || o.presentation.content}
              </TransferButton>
            </div>
          ))}
      </div>

      {!done && (
        <button
          type="button"
          className={`${curBtnPrimary} w-full py-3.5`}
          disabled={busy || slots.includes(null)}
          onClick={() => {
            void send(task, { choiceIds: slots as string[] });
          }}
        >
          Kiểm tra thứ tự
        </button>
      )}

      {last?.correct === false && task.keepCorrect && (
        <div
          role="status"
          className="flex items-center justify-center gap-2.5 rounded-[14px] border-2 border-[#a76620] bg-[#fff0ce] px-4 py-2.5 text-sm font-bold text-[#794208]"
        >
          <ReactionFace key={last.eventId} mood="frown" size={30} />
          <span>
            Các ô đúng được khóa. Chạm ô sai để lấy thẻ ra rồi xếp lại.
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Activity: BucketDropGame ("Kéo thả vào giỏ")
 */
export function BucketBoard({ attempt, tasks, busy, send }: GameProps) {
  const [wrongBucketId, setWrongBucketId] = useState<string | null>(null);
  const blocked = tasks.filter((t) => t.blockedReason);
  const pending = (
    <>
      {blocked.map((t) => (
        <p
          key={t.id}
          role="status"
          className="rounded-[14px] border-2 border-[#f3d47c] bg-[#fff0ce] p-4 text-sm font-bold text-[#794208]"
        >
          <strong>{t.label}</strong>: {t.blockedReason}
        </p>
      ))}
    </>
  );

  const task = tasks.find((t) => !t.blockedReason && !taskDone(attempt, t));
  if (!task) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-center gap-3 rounded-[18px] border-2 border-[#258767] bg-[#e1f7ea] p-5 text-base font-black text-[#126048]">
          <ReactionFace mood="smile" size={40} />
          <span>
            {blocked.length
              ? "Đã xử lý các mục có giỏ; còn mục chờ biên tập."
              : "✓ Đã phân loại đủ các thẻ trong lượt!"}
          </span>
        </div>
        {pending}
      </div>
    );
  }

  const last = latest(attempt, task.id);
  const choose = async (id: string) => {
    const res = await send(task, { choiceIds: [id] });
    if (res?.correct === false) setWrongBucketId(id);
    else setWrongBucketId(null);
  };

  return (
    <div className="space-y-5">
      <p className="text-center text-sm font-extrabold text-[#3d526a]">
        ☝ Chạm vào giỏ hoặc kéo thẻ vào giỏ tương ứng.
      </p>

      <article
        className={`mx-auto max-w-md space-y-3 rounded-[20px] border-2 bg-white p-4 shadow-[0_4px_0_#d5e5f3] ${
          last?.correct === false
            ? "border-[#a76620] bg-[#fff9eb]"
            : "border-[#c8d9e9]"
        }`}
      >
        <LearningItemRenderer value={task.prompt} />
        {task.sample && <LearningItemRenderer value={task.sample} />}
        <TransferButton
          label={`Kéo thẻ ${task.label}`}
          disabled={busy}
          onSelect={() => {}}
          onDrop={(id) => void choose(id)}
          className="w-full !bg-[#e5f1ff] !border-[#8cb5de]"
        >
          <GripVertical size={18} aria-hidden="true" />
          <span>Kéo thẻ {task.label}</span>
        </TransferButton>
      </article>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {task.options?.map((o) => {
          const isWrong = wrongBucketId === o.id && last?.correct === false;
          return (
            <button
              type="button"
              key={o.id}
              data-drop-id={o.id}
              aria-label={`Giỏ ${o.presentation.content}`}
              disabled={busy}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void choose(o.id);
              }}
              onClick={() => void choose(o.id)}
              className={`flex min-h-36 flex-col items-center justify-center gap-2 rounded-[18px] rounded-b-[32px] border-[3px] p-3 font-black transition-all focus-visible:outline-3 focus-visible:outline-[#15478b] disabled:opacity-50 ${
                isWrong
                  ? "border-[#a76620] bg-[#fff0ce] text-[#794208]"
                  : "border-[#f3b978] bg-[#fff7ed] text-[#9a3412] shadow-[0_5px_0_#f7d6b0] hover:-translate-y-0.5 hover:border-[#ea8c30] hover:bg-[#ffedd5]"
              }`}
            >
              {isWrong ? (
                <ReactionFace key={last?.eventId} mood="frown" size={34} />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#c2410c] shadow-sm"
                >
                  <ShoppingBasket size={24} />
                </span>
              )}
              <div className="w-full">
                <LearningItemRenderer
                  value={o.presentation}
                  compact
                  controls={false}
                />
              </div>
            </button>
          );
        })}
      </div>

      {last?.correct === false && (
        <div
          role="status"
          className="flex items-center justify-center gap-2.5 rounded-[14px] border-2 border-[#a76620] bg-[#fff0ce] px-4 py-2.5 text-sm font-bold text-[#794208]"
        >
          <ReactionFace key={last.eventId} mood="frown" size={30} />
          <span>Chưa đúng rồi! Thẻ được giữ lại để em thử giỏ khác nhé.</span>
        </div>
      )}
      {pending}
    </div>
  );
}

/**
 * Activity: MemoryCardGame ("Lật thẻ tìm cặp")
 * - Playful card back with universal FlipCardIcon
 * - Smiley face on matched pairs & gentle Frown face on brief mismatch reveal
 */
export function MemoryBoard({
  attempt,
  task,
  busy,
  send,
}: Omit<GameProps, "tasks"> & { task: AttemptTask }) {
  const last = latest(attempt, task.id);
  const [hiddenEvent, setHiddenEvent] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealed =
    last?.pairMatched === false && hiddenEvent !== last.eventId
      ? last.revealedIds || []
      : [];

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (last?.revealedIds && last.pairMatched === false) {
      timer.current = setTimeout(() => setHiddenEvent(last.eventId), 1000);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [last?.eventId, last?.pairMatched, last?.revealedIds]);

  const matched = last?.matchedIds || [];
  const open = [...(last?.openCardId ? [last.openCardId] : []), ...revealed];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#dce9f6] bg-[#f4f9fe] px-4 py-2.5">
        <p className="text-sm font-black text-[#103458]" role="status">
          Đã ghép {matched.length / 2}/{task.pairCount} cặp · {last?.moves || 0}{" "}
          lượt lật
        </p>
        <p className="text-xs font-bold text-[#3d526a]">
          Chọn hai thẻ để tìm cặp tương ứng. Không có đếm ngược.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {task.cards?.map((card, i) => {
          const isMatched = matched.includes(card.id);
          const isMismatch = revealed.includes(card.id);
          const face = isMatched || open.includes(card.id);

          return (
            <article
              key={card.id}
              className={`flex min-h-40 flex-col justify-center rounded-[20px] border-2 p-3 transition-all ${
                isMatched
                  ? "border-[#258767] bg-[#e1f7ea] shadow-[0_4px_0_#b6e6cd]"
                  : isMismatch
                    ? "border-[#a76620] bg-[#fff0ce]"
                    : face
                      ? "border-[#125a9f] bg-[#e8f3ff] ring-4 ring-[#d4e9ff]"
                      : "border-[#c8d9e9] bg-white shadow-[0_4px_0_#d5e5f3]"
              }`}
            >
              {face ? (
                <>
                  <LearningItemRenderer value={card.presentation} compact />
                  <span className="mt-2 flex items-center justify-center gap-1.5 text-xs font-black">
                    {isMatched ? (
                      <>
                        <ReactionFace mood="smile" size={24} animated={false} />
                        <span className="text-[#126048]">✓ Đã tìm cặp</span>
                      </>
                    ) : isMismatch ? (
                      <>
                        <ReactionFace mood="frown" size={24} />
                        <span className="text-[#794208]">Chưa giống</span>
                      </>
                    ) : (
                      <span className="text-[#125a9f]">Đang xem</span>
                    )}
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  aria-label={`Lật thẻ ${i + 1}`}
                  title={`Lật thẻ ${i + 1}`}
                  disabled={busy || revealed.length > 0 || taskDone(attempt, task)}
                  onClick={() => {
                    void send(task, { action: "flip", cardId: card.id });
                  }}
                  className="flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-[#b9d7fb] bg-gradient-to-b from-[#e9f4ff] to-[#d5e8ff] text-[#125a9f] transition-all hover:from-[#dceeff] hover:to-[#c4e0ff] focus-visible:outline-3 focus-visible:outline-[#15478b] disabled:opacity-50"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm">
                    <FlipCardIcon flipped={false} size={26} />
                  </span>
                  <span className="text-xs font-black text-[#103458]">
                    {i + 1}
                  </span>
                </button>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
