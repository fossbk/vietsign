"use client";

import React, { useState } from "react";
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
  nextActivityHref?: string;
}

type Runtime = ReturnType<typeof useCurriculumAttempt>;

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
      activityOrder={props.activityOrder}
      totalActivities={props.totalActivities}
      nextActivityHref={props.nextActivityHref}
    />
  );
}

function AttemptSession({
  runtime,
  attempt,
  activityOrder,
  totalActivities,
  nextActivityHref,
}: {
  runtime: Runtime;
  attempt: CurriculumAttempt;
  activityOrder?: number;
  totalActivities?: number;
  nextActivityHref?: string;
}) {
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
  const last = attempt.answers.at(-1);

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
    (game === "MemoryCardGame" && tasks[0]?.kind === "pair")
  ) {
    view = <MatchingBoard {...props} />;
  } else if (game === "BucketDropGame") {
    view = <BucketBoard {...props} />;
  } else if (game === "MemoryCardGame" && tasks[0]?.kind === "memory") {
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
      className="curriculum-scope mx-auto max-w-5xl space-y-5 text-[#192c44]"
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
          {attempt.config.icon ? (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-white bg-white p-1.5 shadow-sm">
              <Image
                unoptimized
                width={56}
                height={56}
                src={attempt.config.icon}
                alt="Biểu tượng hoạt động"
                className="h-full w-full object-contain"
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
              {runtime.title}
            </h2>
            {attempt.config.instruction && (
              <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs font-semibold text-[#3d526a] sm:text-sm">
                {attempt.config.instruction}
              </p>
            )}
          </div>
        </div>

        <ActivityGuideTrigger
          gameType={game}
          instruction={attempt.config.instruction}
        />
      </header>

      {/* Draft & Preview Notices */}
      {attempt.isPreview && (
        <p className="rounded-[14px] border border-[#f3d47c] bg-[#fff5d6] px-4 py-2.5 text-xs font-bold text-[#794208] sm:text-sm">
          Xem thử nội dung đang biên soạn. Kết quả thử được lưu riêng.
        </p>
      )}
      {attempt.isPreview && attempt.config.previewNavigation && (
        <>
          <p
            role="note"
            className="rounded-[14px] border border-[#b9d7fb] bg-[#e5f1ff] px-4 py-2.5 text-xs font-bold text-[#103458] sm:text-sm"
          >
            Chế độ xem nháp: giáo viên có thể đổi lượt để kiểm tra học liệu. Đây
            không phải điều kiện mở khóa dành cho học sinh.
          </p>
          {!!attempt.config.draftNotices?.length && (
            <details className="rounded-[16px] border border-[#f3d47c] bg-[#fff5d6] p-4 text-sm text-[#794208]">
              <summary className="min-h-11 cursor-pointer font-black">
                Nội dung cần duyệt
                {attempt.config.sourcePackage?.phase
                  ? ` · ${attempt.config.sourcePackage.phase}`
                  : ""}
              </summary>
              <ul className="mt-2 list-disc space-y-2 pl-5 font-semibold">
                {attempt.config.draftNotices.map((notice, i) => (
                  <li key={i}>{notice}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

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
          <p>Đã có nội dung nháp mới. Lượt đang mở vẫn giữ phiên bản cũ.</p>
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
            {game === "MemoryCardGame" && (
              <p className="rounded-full border-2 border-[#c8d9e9] bg-[#f4f9fe] px-5 py-2 text-base font-black text-[#103458]">
                Số lượt lật: {attempt.result.moves}
              </p>
            )}
          </div>

          {attempt.result.firstCorrect !== undefined &&
            game === "ChoiceQuizGame" && (
              <p className="text-sm font-bold text-[#3d526a]">
                Đúng ngay lần đầu: {attempt.result.firstCorrect}/
                {attempt.result.required} mục. Kết quả sau thử lại được lưu
                riêng.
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
                className={curBtnSecondary}
                disabled={busy}
                onClick={() => void runtime.restart()}
              >
                <RotateCcw size={17} aria-hidden="true" />
                <span>Chơi lượt mới</span>
              </button>
            )}
            {nextActivityHref && (
              <Link href={nextActivityHref} className={curBtnPrimary}>
                <span>Hoạt động sau</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            )}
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

          {/* Round Pills (shown when multiple rounds or previewing) */}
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
                  {r.complete ? "✓ " : !r.available ? "🔒 " : ""}Lượt {i + 1} ·{" "}
                  {r.title}
                </button>
              ))}
            </nav>
          )}

          {/* Active Game View */}
          <div key={`${attempt.attemptId}:${round.id}`}>{view}</div>

          {/* Persistent Expressive Smiley / Frown Reaction Banner */}
          {last?.correct === true && (
            <ReactionBanner
              animKey={last.eventId}
              mood="smile"
              title={
                last.eventKind === "view"
                  ? "✓ Đã ghi nhận xem thẻ!"
                  : "✓ Đúng rồi! Giỏi quá!"
              }
              subtitle={
                last.eventKind === "view"
                  ? "Đây là tiến độ xem, chưa phải đánh giá kỹ năng."
                  : undefined
              }
            />
          )}
          {last?.correct === false && (
            <ReactionBanner
              animKey={last.eventId}
              mood="frown"
              title={
                last.exhausted
                  ? "Đã hết lượt thử cho mục này."
                  : "Chưa đúng, hãy thử lại nhé!"
              }
              subtitle={
                last.exhausted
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
                  className={curBtnPrimary}
                  disabled={
                    busy || !round.complete || !rounds[index + 1].available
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
