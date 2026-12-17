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
  ready_to_submit: "Đủ mục, chưa lưu kết quả",
  viewed: "Đã xem",
  submitted: "Đã nộp",
  pending_review: "Chờ nhận xét",
  needs_revision: "Cần làm lại",
  reviewed: "Đã nhận xét",
  completed: "Hoàn thành chính thức",
  practiced: "Đã làm bản nháp",
};

async function localDrafts() {
  const ids = await draftAttemptIds().catch(() => []);
  if (!ids.length) return [];
  const user = JSON.parse(localStorage.getItem("user") || "null");
  const userId = user?.user_id || user?.id;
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
  const now = JSON.parse(localStorage.getItem("user") || "null");
  if (String(now?.user_id || now?.id) !== String(userId)) return [];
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

export function LearningCount({ value }: { value: LearningCounts }) {
  return (
    <div className="space-y-1 text-xs font-bold text-[#3d526a] sm:text-sm">
      <p>
        Đã thử {value.attempted}/{value.total} hoạt động/phương án
      </p>
      <p className="font-extrabold text-[#126048]">
        Hoàn thành chính thức: {value.officialCompleted}
      </p>
      {(
        [
          "in_progress",
          "ready_to_submit",
          "viewed",
          "submitted",
          "pending_review",
          "needs_revision",
          "reviewed",
          "practiced",
        ] as LearningStatus[]
      )
        .filter((s) => value.statuses[s])
        .map((s) => (
          <span
            key={s}
            className="mr-2 mt-1 inline-block rounded-full bg-[#e5f1ff] px-2.5 py-0.5 text-xs font-extrabold text-[#103458]"
          >
            {learningLabels[s]}: {value.statuses[s]}
          </span>
        ))}
    </div>
  );
}

export function LearningState({ value }: { value: LearningProgress }) {
  return (
    <div
      className="space-y-1 rounded-xl bg-[#f4f9fe] p-2.5 text-xs text-[#3d526a]"
      aria-label="Tiến độ lượt làm bài"
    >
      <p className="font-black text-[#103458]">
        {learningLabels[value.status]}
        {value.isResubmission ? " · Lần nộp lại" : ""}
      </p>
      <p className="font-semibold">
        {value.done}/{value.required} mục{" "}
        {value.isResubmission ? "cần làm lại" : "đã làm"}
        {value.viewed ? ` · Đã xem ${value.viewed} mục` : ""}
        {value.submitted ? ` · Đã nộp ${value.submitted} clip` : ""}
      </p>
      {value.nextTaskLabel && <p>Mục tiếp theo: {value.nextTaskLabel}</p>}
      {value.waitingD08 && <p>Chưa phân công người nhận xét bài tự học.</p>}
      {value.isPreview && <p>Kết quả nháp; chưa tính hoàn thành chính thức.</p>}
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
        <div role="alert" className="space-y-2.5">
          <p className="text-sm font-bold text-[#8b2332]">{error}</p>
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
            <p className="text-xs font-semibold text-[#3d526a]">
              Tiến độ bản nháp và nhận xét được hiển thị riêng. D07/D08 còn chờ
              chốt.
            </p>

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
                Chưa có mục đang làm cần tiếp tục. Xem bài được giao trong lớp
                hoặc nội dung đã mở bên dưới.
              </p>
            )}
          </>
        )
      )}
    </section>
  );
}
