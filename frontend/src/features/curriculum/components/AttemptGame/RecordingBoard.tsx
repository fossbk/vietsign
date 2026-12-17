"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { CurriculumAttempt } from "@/domain/entities/Curriculum";
import { GameProps } from "./GameViews";
import { RecordingTask, SubmittedRecording } from "./RecordingTask";
import { LearningItemRenderer } from "./LearningItemRenderer";
import { curBtnPrimary, curBtnSecondary, curBtnSuccess } from "../curriculumTheme";

export function RecordingBoard({
  attempt,
  tasks,
  busy,
  send,
  fixture,
}: { attempt: CurriculumAttempt; fixture: boolean } & GameProps) {
  const [selected, setSelected] = useState(
    () =>
      tasks.find(
        (t) => !attempt.recording?.items.find((i) => i.taskId === t.id)?.uploadId,
      )?.id ||
      tasks[0]?.id ||
      "",
  );
  const task = tasks.find((t) => t.id === selected) || tasks[0];
  if (!task) return null;
  const submission = attempt.recording?.items.find((i) => i.taskId === task.id);
  const finalized = attempt.status === "finalized";

  return (
    <div className="space-y-5">
      <nav aria-label="Các mục thực hành" className="flex flex-wrap gap-2">
        {tasks.map((t) => {
          const item = attempt.recording?.items.find((i) => i.taskId === t.id);
          const isCurrent = t.id === task.id;
          const isSubmitted = Boolean(item?.uploadId);
          return (
            <button
              type="button"
              key={t.id}
              className={
                isCurrent
                  ? curBtnPrimary
                  : isSubmitted
                    ? `${curBtnSuccess} !opacity-95`
                    : curBtnSecondary
              }
              disabled={busy}
              aria-current={isCurrent ? "step" : undefined}
              onClick={() => setSelected(t.id)}
            >
              {isSubmitted && (
                <Check size={16} strokeWidth={3} aria-hidden="true" />
              )}
              <span>
                Mục {t.label || t.id} · {isSubmitted ? "Đã nộp" : "Chưa nộp"}
              </span>
            </button>
          );
        })}
      </nav>

      {/* 2-column demo-inspired practice layout */}
      <div className="grid gap-5 lg:grid-cols-[minmax(240px,1fr)_minmax(0,1.45fr)]">
        <div className="space-y-3 rounded-[20px] border-2 border-[#dce9f6] bg-[#f4f9fe] p-4">
          <p className="text-xs font-black uppercase tracking-wide text-[#125a9f]">
            Mẫu ký hiệu
          </p>
          <LearningItemRenderer value={task.prompt} />
          {task.sample && <LearningItemRenderer value={task.sample} />}
        </div>

        <div className="rounded-[20px] border-2 border-[#dce9f6] bg-[#f8fbff] p-4">
          {task.blockedReason ? (
            <p
              role="note"
              className="rounded-[14px] border border-[#f3d47c] bg-[#fff0ce] p-4 text-sm font-bold text-[#794208]"
            >
              {task.blockedReason}
            </p>
          ) : finalized ? (
            <SubmittedRecording
              key={task.id}
              attemptId={attempt.attemptId}
              submission={submission}
            />
          ) : (
            <RecordingTask
              key={`${attempt.attemptId}:${task.id}`}
              attemptId={attempt.attemptId}
              task={task}
              disabled={busy}
              fixture={fixture}
              send={send}
              submission={submission}
            />
          )}
        </div>
      </div>
    </div>
  );
}
