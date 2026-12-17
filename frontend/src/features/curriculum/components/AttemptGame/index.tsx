"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, RotateCcw, Sparkles } from "lucide-react";
import {
  CurriculumActivity,
  CurriculumAttempt,
} from "@/domain/entities/Curriculum";
import { useCurriculumAttempt, taskDone } from "./useCurriculumAttempt";
import {
  BucketBoard,
  FlipCards,
  MatchingBoard,
  MemoryBoard,
  QuizTask,
  SequenceTask,
  TaskSteps,
} from "./GameViews";
import { LearningItemRenderer } from "./LearningItemRenderer";
import { Recorder } from "./Recorder";
import { CompoundLearning } from "./CompoundLearning";
import { RecordingBoard } from "./RecordingBoard";
import { FeedbackPanel } from "./FeedbackPanel";
import { getCurriculumActivityIcon } from "../CurriculumList/activityIcons";
import {
  curBtnPrimary,
  curBtnSecondary,
  curBtnSuccess,
  getGameTypeTheme,
} from "../curriculumTheme";
import {
  ActivityGuideTrigger,
  ActivityMedallion,
  ActivityStepStrip,
  MiniProgressPills,
  ReactionBanner,
  ReactionFace,
  ReactionMood,
  ReactionToast,
} from "../CurriculumVisuals";

export interface AttemptGameProps {
  activityCode: string;
  activity?: CurriculumActivity;
  classPracticeId?: string;
  initialAttemptId?: string;
  onComplete?: () => void;
  activityOrder?: number;
  totalActivities?: number;
  nextHref?: string;
  nextLabel?: string;
  backHref?: string;
  backLabel?: string;
}

type Runtime = ReturnType<typeof useCurriculumAttempt>;

const ROUND_TITLE_MAP: Record<string, string> = {
  symbols: "Ký hiệu",
  words: "Từ vựng",
  letters: "Chữ cái",
  numbers: "Chữ số",
  quantities: "Số lượng",
  phrases: "Từ ghép",
  "atomic-phrases": "Từ ghép",
  "source-questions": "Câu hỏi",
  "source-distractors": "Chọn thẻ chữ",
  "source-distractors-extra": "Chọn thẻ chữ (mở rộng)",
  "confusable-pairs": "Cặp dễ nhầm",
  "count-objects": "Đếm đồ vật",
  "number-hand": "Số và ký hiệu",
  "word-meaning": "Từ và hình ảnh",
  "tone-baskets": "Phân loại dấu thanh",
  "five-pairs": "Tìm cặp",
  "six-pairs": "Tìm cặp",
  "three-sequences": "Điền dãy số",
  ascending: "Xếp tăng dần",
  descending: "Xếp giảm dần",
  advanced: "Nâng cao",
  ca: "Nhóm ca / cà / cá",
  be: "Nhóm bè / bé / bế / bê",
  o: "Nhóm vần o",
  oo: "Nhóm vần ô",
};

function formatRoundButtonLabel(title: string, index: number) {
  const clean = title.trim();
  const prefix = `Lượt ${index + 1}`;
  if (!clean || clean === prefix) return prefix;
  const partMatch = clean.match(/^([a-z0-9-]+)(?:\s*·\s*(.+))$/);
  if (partMatch && ROUND_TITLE_MAP[partMatch[1]]) {
    return `${prefix} · ${ROUND_TITLE_MAP[partMatch[1]]} · ${partMatch[2]}`;
  }
  if (ROUND_TITLE_MAP[clean]) return `${prefix} · ${ROUND_TITLE_MAP[clean]}`;
  return `${prefix} · ${clean}`;
}

function formatActivityTitle(title: string) {
  return title.replace(/^(\d+)\.\s*/, "$1. ").replace(/\s{2,}/g, " ").trim();
}

export function AttemptGame(props: AttemptGameProps) {
  const runtime = useCurriculumAttempt(props);
  if (!runtime.attempt) {
    return (
      <div
        className="curriculum-scope space-y-4 rounded-[22px] border-2 border-[#c8d9e9] bg-white p-8 text-center"
        role="status"
      >
        {runtime.busy ? (
          <p className="text-base font-extrabold text-[#125a9f]">
            Đang tải phiên làm bài…
          </p>
        ) : (
          <>
            <p role="alert" className="text-base font-bold text-[#8b2332]">
              {runtime.error}
            </p>
            <button
              type="button"
              className={curBtnPrimary}
              onClick={() => void runtime.reload()}
            >
              Thử lại
            </button>
          </>
        )}
      </div>
    );
  }
  return (
    <AttemptSession
      key={runtime.attempt.attemptId}
      runtime={runtime}
      attempt={runtime.attempt}
      activityCode={props.activityCode}
      activityOrder={props.activityOrder}
      totalActivities={props.totalActivities}
      nextHref={props.nextHref}
      nextLabel={props.nextLabel}
      backHref={props.backHref}
      backLabel={props.backLabel}
    />
  );
}

function AttemptSession({
  runtime,
  attempt,
  activityCode,
  activityOrder,
  totalActivities,
  nextHref,
  nextLabel,
  backHref,
  backLabel,
}: {
  runtime: Runtime;
  attempt: CurriculumAttempt;
  activityCode: string;
  activityOrder?: number;
  totalActivities?: number;
  nextHref?: string;
  nextLabel?: string;
  backHref?: string;
  backLabel?: string;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const wasFinalized = useRef(Boolean(attempt.result));

  useEffect(() => {
    const isFinalized = Boolean(attempt.result);
    if (isFinalized && !wasFinalized.current) {
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    wasFinalized.current = isFinalized;
  }, [attempt.result]);

  const rounds = attempt.config.rounds || [
    {
      id: "legacy",
      title: "Lượt 1",
      available: true,
      complete: attempt.config.tasks.every((t) => taskDone(attempt, t)),
      solved: false,
    },
  ];
  const [roundId, setRoundId] = useState(
    () => rounds.find((r) => r.available && !r.complete)?.id || rounds[0].id,
  );
  const round = rounds.find((r) => r.id === roundId) || rounds[0];
  const index = rounds.indexOf(round);
  const tasks = attempt.config.tasks.filter(
    (t) => (t.roundId || "legacy") === round.id,
  );
  const answered = attempt.config.tasks.filter((t) =>
    taskDone(attempt, t),
  ).length;
  const allDone = answered === attempt.config.tasks.length;
  const { busy, send } = runtime;
  const props = { attempt, tasks, busy, send };
  const game = attempt.config.game_type;
  const theme = getGameTypeTheme(game);
  const roundTaskIds = new Set(tasks.map((t) => t.id));
  const lastRoundAnswer = attempt.answers
    .filter((a) => roundTaskIds.has(a.taskId))
    .at(-1);
  const last = attempt.answers.at(-1);
  const hasInlineFeedback = [
    "ChoiceQuizGame",
    "SequenceOrderGame",
    "BucketDropGame",
    "MemoryCardGame",
  ].includes(game);
  const firstKind = tasks[0]?.kind;

  // Prefer explicit config icon, else official lesson artwork icon, else Lucide medallion
  const headerIconUrl =
    attempt.config.icon ||
    getCurriculumActivityIcon(activityCode, game, runtime.title);

  // Track initial answer count on mount so only fresh interactions show the floating smiley/frown toast
  const [initialAnswerCount] = useState(attempt.answers.length);
  const toast: { mood: ReactionMood; message: string; key: string } | null =
    attempt.answers.length > initialAnswerCount && last?.eventId
      ? last.correct === true
        ? {
            mood: "smile",
            message:
              last.eventKind === "view"
                ? "Đã xem thẻ! Giỏi lắm!"
                : "Đúng rồi! Tuyệt vời!",
            key: last.eventId,
          }
        : last.correct === false
          ? {
              mood: "frown",
              message: last.exhausted
                ? "Cố gắng lần sau nhé!"
                : "Chưa đúng, thử lại nhé!",
              key: last.eventId,
            }
          : last.reviewStatus === "pending_review"
            ? {
                mood: "smile",
                message: "Đã nộp video! Rất tốt!",
                key: last.eventId,
              }
            : null
      : null;

  let view: React.ReactNode;
  if (game === "VideoPracticeRecorder" && attempt.recording) {
    view = (
      <RecordingBoard
        {...props}
        busy={busy || runtime.pendingOperation}
        fixture={false}
      />
    );
  } else if (game === "FlipCardViewer") {
    view = <FlipCards {...props} />;
  } else if (
    game === "LineMatchingGame" ||
    game === "JigsawPuzzleGame" ||
    (game === "MemoryCardGame" && firstKind === "pair")
  ) {
    view = <MatchingBoard {...props} />;
  } else if (game === "BucketDropGame") {
    view = <BucketBoard {...props} />;
  } else if (game === "MemoryCardGame" && firstKind === "memory" && tasks[0]) {
    view = (
      <MemoryBoard
        attempt={attempt}
        task={tasks[0]}
        busy={busy}
        send={send}
      />
    );
  } else {
    view = (
      <TaskSteps {...props}>
        {(task) =>
          task.kind === "sequence" ? (
            <SequenceTask
              key={task.id}
              attempt={attempt}
              task={task}
              busy={busy}
              send={send}
            />
          ) : task.kind === "recording" ? (
            <div className="space-y-4">
              <LearningItemRenderer value={task.prompt} />
              {task.sample && <LearningItemRenderer value={task.sample} />}
              <Recorder
                key={`${attempt.attemptId}:${task.id}`}
                attemptId={attempt.attemptId}
                task={task}
                disabled={busy || taskDone(attempt, task)}
                onUpload={async (uploadId) => {
                  await send(task, { uploadId });
                }}
              />
            </div>
          ) : (
            <QuizTask
              key={task.id}
              attempt={attempt}
              task={task}
              busy={busy}
              send={send}
            />
          )
        }
      </TaskSteps>
    );
  }

  return (
    <section
      ref={sectionRef}
      className="curriculum-scope mx-auto max-w-5xl scroll-mt-20 space-y-5 text-[#192c44]"
      aria-label="Hoạt động ký hiệu"
    >
      {toast && (
        <ReactionToast
          key={toast.key}
          mood={toast.mood}
          message={toast.message}
          eventKey={toast.key}
        />
      )}

      {/* Tinted Activity Header Banner (matches demo .activity-head) */}
      <header
        className={`flex flex-wrap items-center justify-between gap-4 rounded-[20px] border-2 px-4 py-3.5 sm:px-5 sm:py-4 ${theme.tintBg} ${theme.tintBorder}`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          {headerIconUrl ? (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-white p-1 shadow-sm">
              <Image
                unoptimized
                width={56}
                height={56}
                src={headerIconUrl}
                alt="Biểu tượng hoạt động"
                className="h-full w-full object-contain mix-blend-multiply"
              />
            </div>
          ) : (
            <ActivityMedallion gameType={game} size="md" />
          )}

          <div className="min-w-0">
            <p className={`text-xs font-extrabold sm:text-sm ${theme.accentText}`}>
              {activityOrder && totalActivities
                ? `Hoạt động ${activityOrder}/${totalActivities} · ${theme.shortLabel}`
                : theme.label}
            </p>
            <h2 className="truncate text-xl font-black tracking-tight text-[#103458] sm:text-2xl md:text-3xl">
              {formatActivityTitle(runtime.title)}
            </h2>
          </div>
        </div>

        <ActivityGuideTrigger gameType={game} />
      </header>

      {attempt.config.compound && (
        <CompoundLearning
          content={attempt.config.compound}
          taskIds={attempt.config.tasks.map((t) => t.id)}
        />
      )}

      {runtime.updateAvailable && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border-2 border-[#b9d7fb] bg-[#e5f1ff] p-4 text-sm font-bold text-[#103458]"
        >
          <p>Đã có nội dung mới cho hoạt động này.</p>
          <button
            type="button"
            className={curBtnPrimary}
            disabled={busy}
            onClick={() => void runtime.restart()}
          >
            Bắt đầu lượt với nội dung mới
          </button>
        </div>
      )}

      <FeedbackPanel attempt={attempt} reload={() => runtime.reload()} />

      {runtime.error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border-2 border-[#d6949e] bg-[#fff0f1] p-4 text-sm font-bold text-[#8b2332]"
        >
          <p>{runtime.error}</p>
          <button
            type="button"
            className={curBtnSecondary}
            disabled={busy}
            onClick={() => void runtime.retry()}
          >
            Thử lại thao tác
          </button>
        </div>
      )}

      {busy && (
        <p role="status" className="text-center text-sm font-bold text-[#125a9f]">
          Đang lưu thao tác…
        </p>
      )}

      {/* Result Celebration Card OR Active Learning Stage */}
      {attempt.result ? (
        <div className="space-y-5 rounded-[22px] border-2 border-[#c8d9e9] bg-white p-6 text-center shadow-[0_5px_0_#d5e5f3] sm:p-8">
          <div className="mx-auto flex justify-center">
            <ReactionFace
              mood={
                attempt.review?.status === "needs_revision"
                  ? "frown"
                  : "celebrate"
              }
              size={84}
            />
          </div>

          <h3 className="text-2xl font-black text-[#103458] sm:text-3xl">
            {attempt.review?.status === "reviewed"
              ? "Đã nhận xét đủ các mục"
              : attempt.review?.status === "needs_revision"
                ? "Có mục cần làm lại"
                : attempt.review?.status === "resubmitted"
                  ? "Đã có lần nộp lại"
                  : attempt.result.reviewStatus === "pending_review"
                    ? "Đã nộp, đang chờ nhận xét"
                    : attempt.result.reviewStatus === "viewed_all"
                      ? "Đã xem đủ các thẻ"
                      : attempt.result.isCompleted
                        ? "Đã đạt yêu cầu"
                        : "Đã lưu lượt làm bài"}
          </h3>

          <div className="flex flex-wrap items-center justify-center gap-3">
            {attempt.result.reviewStatus === "assessed" && (
              <p className="rounded-full border-2 border-[#258767] bg-[#e1f7ea] px-5 py-2 text-lg font-black text-[#126048]">
                Điểm: {attempt.result.score}
              </p>
            )}
            {game === "MemoryCardGame" && attempt.result.moves !== undefined && (
              <p className="rounded-full border-2 border-[#c8d9e9] bg-[#f4f9fe] px-5 py-2 text-base font-black text-[#103458]">
                Số lượt lật: {attempt.result.moves}
              </p>
            )}
          </div>

          {attempt.result.firstCorrect !== undefined &&
            game === "ChoiceQuizGame" && (
              <p className="text-sm font-bold text-[#3d526a]">
                Đúng ngay lần đầu: {attempt.result.firstCorrect}/
                {attempt.result.required} mục.
              </p>
            )}

          {attempt.result.stars > 0 && (
            <p
              aria-label={`${attempt.result.stars} sao`}
              className="text-4xl tracking-widest animate-cur-pop"
            >
              {"⭐".repeat(attempt.result.stars)}
            </p>
          )}

          {attempt.recording && (
            <div className="pt-2 text-left">
              <RecordingBoard
                attempt={attempt}
                tasks={attempt.config.tasks}
                busy={busy}
                send={send}
                fixture={false}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {runtime.canRestart && (
              <button
                type="button"
                className={nextHref ? curBtnSecondary : curBtnPrimary}
                disabled={busy}
                onClick={() => void runtime.restart()}
              >
                <RotateCcw size={17} aria-hidden="true" />
                <span>Chơi lượt mới</span>
              </button>
            )}
            {nextHref && (
              <Link href={nextHref} className={curBtnPrimary}>
                <span>{nextLabel || "Hoạt động tiếp theo"}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            )}
            <Link
              href={
                backHref ||
                (attempt.review?.practiceId
                  ? `/curriculum/class-practice/${attempt.review.practiceId}`
                  : "/curriculum")
              }
              className={curBtnSecondary}
            >
              {backLabel ||
                (attempt.review?.practiceId
                  ? "Về thực hành lớp"
                  : "Về chương trình ký hiệu")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-5 rounded-[22px] border-2 border-[#c8d9e9] bg-white p-4 shadow-[0_5px_0_#d5e5f3] sm:p-6">
          {/* Visual 2–3 Step Guide Strip */}
          <ActivityStepStrip steps={theme.steps} />

          {/* Progress Strip & Numbered Mini-Progress Pills */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                className="text-sm font-black text-[#103458]"
                aria-label="Tiến độ hoạt động"
              >
                Đã làm {answered}/{attempt.config.tasks.length} mục · Lượt{" "}
                {index + 1}/{rounds.length}
              </p>
              <MiniProgressPills
                items={attempt.config.tasks.map((t) => ({
                  id: t.id,
                  done: taskDone(attempt, t),
                }))}
              />
            </div>
            <progress
              aria-label="Tiến độ các mục"
              value={answered}
              max={attempt.config.tasks.length}
              className="cur-progress h-3 w-full overflow-hidden rounded-full"
            />
          </div>

          {/* Round Pills */}
          {rounds.length > 1 && (
            <nav aria-label="Các lượt chơi" className="flex flex-wrap gap-2">
              {rounds.map((r, i) => (
                <button
                  type="button"
                  key={r.id}
                  className={
                    r.id === round.id
                      ? curBtnPrimary
                      : r.complete
                        ? `${curBtnSuccess} !opacity-90`
                        : curBtnSecondary
                  }
                  disabled={busy || !r.available}
                  aria-current={r.id === round.id ? "step" : undefined}
                  onClick={() => setRoundId(r.id)}
                >
                  {r.complete ? "✓ " : !r.available ? "🔒 " : ""}
                  {formatRoundButtonLabel(r.title, i)}
                </button>
              ))}
            </nav>
          )}

          {/* Active Game View */}
          <div key={`${attempt.attemptId}:${round.id}`} className="overflow-hidden">
            {view}
          </div>

          {/* Persistent Expressive Smiley / Frown Reaction Banner for non-inline games */}
          {!hasInlineFeedback && lastRoundAnswer?.correct === true && (
            <ReactionBanner
              animKey={lastRoundAnswer.eventId}
              mood="smile"
              title={
                lastRoundAnswer.eventKind === "view"
                  ? "✓ Đã xem thẻ!"
                  : "✓ Đúng rồi! Giỏi quá!"
              }
            />
          )}
          {!hasInlineFeedback && lastRoundAnswer?.correct === false && (
            <ReactionBanner
              animKey={lastRoundAnswer.eventId}
              mood="frown"
              title={
                lastRoundAnswer.exhausted
                  ? "Đã hết lượt thử cho mục này."
                  : "Chưa đúng, hãy thử lại nhé!"
              }
              subtitle={
                lastRoundAnswer.exhausted
                  ? "Hãy xem đáp án được đánh dấu rồi tiếp tục."
                  : "Em đừng lo, thử chọn lại một lần nữa nào!"
              }
            />
          )}

          {/* Stage Footer Action Bar */}
          <div className="space-y-3 border-t border-[#e4eef7] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {runtime.canRestart && (
                <button
                  type="button"
                  className={curBtnSecondary}
                  disabled={busy}
                  onClick={() => void runtime.restart()}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <span>Bắt đầu lượt làm mới</span>
                </button>
              )}
              {index < rounds.length - 1 && (
                <button
                  type="button"
                  className={
                    (round.complete || attempt.config.previewNavigation) &&
                    rounds[index + 1].available
                      ? curBtnPrimary
                      : curBtnSecondary
                  }
                  disabled={
                    busy ||
                    !rounds[index + 1].available ||
                    (!attempt.config.previewNavigation && !round.complete)
                  }
                  onClick={() => setRoundId(rounds[index + 1].id)}
                >
                  <span>Sang lượt tiếp theo</span>
                  <span className="sr-only"> →</span>
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              className={`w-full py-3.5 text-base ${
                allDone ? curBtnSuccess : curBtnSecondary
              }`}
              disabled={busy || !allDone}
              onClick={() => void runtime.submit()}
            >
              {allDone ? (
                <Sparkles size={19} aria-hidden="true" />
              ) : (
                <Check size={18} aria-hidden="true" />
              )}
              <span>Lưu kết quả hoạt động</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
