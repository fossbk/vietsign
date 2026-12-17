"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Play, RefreshCw } from "lucide-react";
import Model, {
  LearningOverview,
  LearningProgress,
  LearningCounts,
  LearningStatus,
} from "@/domain/entities/CurriculumLearning";
import { errorMessage } from "../AttemptGame/useCurriculumAttempt";
import CurriculumModel from "@/domain/entities/Curriculum";
import {
  draftAttemptIds,
  hasLocalRecordingDraft,
} from "../AttemptGame/recordingDrafts";
import {
  curBtnPrimary,
  curBtnSecondary,
  curBtnSuccess,
} from "../curriculumTheme";

export const learningLabels: Record<LearningStatus, string> = {
  not_started: "Chưa làm",
  in_progress: "Đang làm",
  ready_to_submit: "Chờ lưu kết quả",
  viewed: "Đã xem",
  submitted: "Đã nộp",
  pending_review: "Chờ nhận xét",
  needs_revision: "Cần làm lại",
  reviewed: "Đã nhận xét",
  completed: "Đã hoàn thành",
  practiced: "Đã hoàn thành",
};

function readUserId() {
  try {
    const u = JSON.parse(localStorage.getItem("user") || "null");
    return u?.user_id || u?.id || null;
  } catch {
    return null;
  }
}

async function localDrafts() {
  const ids = await draftAttemptIds().catch(() => []);
  if (!ids.length) return [];
  const userId = readUserId();
  if (!userId) return [];
  const found = await Promise.all(
    ids.map(async (id) => {
      try {
        const a = await CurriculumModel.getAttempt(id);
        return a.status === "open" && (await hasLocalRecordingDraft(a))
          ? { attemptId: id, title: a.config.title || "Lượt thực hành" }
          : null;
      } catch {
        return null;
      }
    }),
  );
  if (String(readUserId()) !== String(userId)) return [];
  return found.filter((a): a is { attemptId: string; title: string } => !!a);
}

export function useLearningOverview() {
  const [data, setData] = useState<LearningOverview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    void Model.overview()
      .then(async (r) => {
        r.localDrafts = await localDrafts();
        if (active) {
          setData(r);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [revision]);

  return {
    data,
    error,
    loading,
    reload: () => {
      setLoading(true);
      setRevision((n) => n + 1);
    },
  };
}

export function LearningCount({
  value,
  compact = false,
}: {
  value: LearningCounts;
  compact?: boolean;
}) {
  const percent = value.total
    ? Math.min(100, Math.round((value.attempted / value.total) * 100))
    : 0;
  const doneCount =
    (value.officialCompleted || 0) +
    (value.statuses.practiced || 0) +
    (value.statuses.viewed || 0) +
    (value.statuses.reviewed || 0);
  const inProgressCount =
    (value.statuses.in_progress || 0) + (value.statuses.ready_to_submit || 0);
  const needsRevisionCount = value.statuses.needs_revision || 0;

  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs">
        <span className="whitespace-nowrap rounded-full border border-[#c8d9e9] bg-[#f4f9fe] px-2.5 py-0.5 font-extrabold text-[#103458]">
          Đã học {value.attempted}/{value.total}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full border border-[#c8d9e9] bg-[#f4f9fe] px-3 py-1 font-extrabold text-[#103458]">
          Đã học {value.attempted}/{value.total} hoạt động
        </span>
        {doneCount > 0 && (
          <span className="inline-flex items-center rounded-full border border-[#a5e6c6] bg-[#e1f7ea] px-3 py-1 font-extrabold text-[#126048]">
            Đã hoàn thành: {doneCount}
          </span>
        )}
        {inProgressCount > 0 && (
          <span className="inline-flex items-center rounded-full border border-[#b9d7fb] bg-[#e5f1ff] px-3 py-1 text-xs font-extrabold text-[#125a9f]">
            Đang làm: {inProgressCount}
          </span>
        )}
        {needsRevisionCount > 0 && (
          <span className="inline-flex items-center rounded-full border border-[#f3d47c] bg-[#fff0ce] px-3 py-1 text-xs font-extrabold text-[#794208]">
            Cần làm lại: {needsRevisionCount}
          </span>
        )}
      </div>
      {value.total > 0 && (
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-[#dce9f6]"
          aria-hidden="true"
        >
          <div
            className="h-full rounded-full bg-[#126048] transition-all"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function LearningState({
  value,
  hideStatus = false,
}: {
  value: LearningProgress;
  hideStatus?: boolean;
}) {
  return (
    <div
      className="space-y-1 rounded-xl bg-[#f4f9fe] p-2.5 text-xs text-[#3d526a]"
      aria-label="Tiến độ lượt làm bài"
    >
      {!hideStatus && (
        <p className="font-black text-[#103458]">
          {learningLabels[value.status]}
          {value.isResubmission ? " · Lần nộp lại" : ""}
        </p>
      )}
      <p className="font-semibold">
        {value.done}/{value.required} mục{" "}
        {value.isResubmission ? "cần làm lại" : "đã làm"}
        {value.viewed ? ` · Đã xem ${value.viewed} mục` : ""}
        {value.submitted ? ` · Đã nộp ${value.submitted} clip` : ""}
      </p>
      {value.nextTaskLabel && value.status === "in_progress" && (
        <p className="text-[#3d526a]">Tiếp theo: {value.nextTaskLabel}</p>
      )}
    </div>
  );
}

export function LearningOverviewPanel({
  data,
  error,
  loading,
  reload,
}: ReturnType<typeof useLearningOverview>) {
  return (
    <section
      aria-label="Học tiếp và tiến độ"
      className="space-y-4 rounded-[22px] border-2 border-[#c8d9e9] bg-white p-5 shadow-[0_4px_0_#d5e5f3]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-black text-[#103458]">
          Học tiếp và tiến độ
        </h2>
        <button
          type="button"
          className={`${curBtnSecondary} !min-h-11 !text-xs sm:!text-sm`}
          disabled={loading}
          onClick={reload}
        >
          <RefreshCw
            size={15}
            className={loading ? "animate-spin" : ""}
            aria-hidden="true"
          />
          <span>Cập nhật tiến độ</span>
        </button>
      </div>

      {loading && (
        <p role="status" className="text-sm font-bold text-[#125a9f]">
          Đang cập nhật tiến độ…
        </p>
      )}

      {error ? (
        <div
          role="alert"
          className="space-y-2.5 rounded-[16px] border-2 border-[#d6949e] bg-[#fff0f1] p-4 text-[#8b2332]"
        >
          <p className="text-sm font-bold">{error}</p>
          <button
            type="button"
            className={curBtnPrimary}
            onClick={reload}
          >
            Thử tải lại tiến độ
          </button>
        </div>
      ) : (
        data && (
          <>
            <LearningCount value={data.summary} />

            {data.localDrafts?.length ? (
              <section
                aria-label="Video nháp trên thiết bị"
                className="space-y-2 rounded-[16px] border-2 border-[#f3d47c] bg-[#fff0ce] p-4"
              >
                <h3 className="font-black text-[#794208]">
                  Video nháp chưa nộp trên thiết bị này
                </h3>
                {data.localDrafts.map((d) => (
                  <Link
                    key={d.attemptId}
                    href={`/curriculum/attempts/${d.attemptId}`}
                    className="block min-h-11 py-2 text-sm font-extrabold text-[#125a9f] underline"
                  >
                    Mở video nháp: {d.title}
                  </Link>
                ))}
              </section>
            ) : null}

            {data.resume ? (
              <article className="space-y-3 rounded-[18px] border-2 border-[#258767] bg-[#e1f7ea] p-4">
                <h3 className="text-base font-black text-[#126048]">
                  {data.resume.scope === "class"
                    ? "Ưu tiên thực hành trong lớp"
                    : "Tiếp tục lượt đang làm"}
                </h3>
                <p className="text-sm font-extrabold text-[#103458]">
                  {data.resume.title}
                  {data.resume.className ? ` · ${data.resume.className}` : ""}
                </p>
                <LearningState value={data.resume} />
                <Link
                  data-testid="learning-resume"
                  className={curBtnSuccess}
                  href={data.resume.href}
                >
                  <Play size={16} className="fill-current" aria-hidden="true" />
                  <span>
                    {data.resume.status === "needs_revision"
                      ? "Xem yêu cầu làm lại"
                      : "Học tiếp"}
                  </span>
                </Link>
              </article>
            ) : (
              <p className="text-sm font-semibold text-[#3d526a]">
                Chọn một bài học bên dưới để bắt đầu.
              </p>
            )}
          </>
        )
      )}
    </section>
  );
}
