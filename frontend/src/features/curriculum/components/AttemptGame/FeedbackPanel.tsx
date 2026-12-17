"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { CurriculumAttempt } from "@/domain/entities/Curriculum";
import Model from "@/domain/entities/CurriculumReview";
import { errorMessage } from "./useCurriculumAttempt";
import { curBtnPrimary, curBtnSecondary } from "../curriculumTheme";

export function FeedbackPanel({
  attempt,
  reload,
}: {
  attempt: CurriculumAttempt;
  reload: () => Promise<void>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<string | null>(null);
  const review = attempt.review;
  if (!review) return null;
  if (review.scope === "self_study_draft") return null;

  const resubmit = async () => {
    setBusy(true);
    setError("");
    request.current ||= crypto.randomUUID();
    try {
      const child = await Model.resubmit(attempt.attemptId, request.current);
      router.push(`/curriculum/attempts/${child.attemptId}`);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const pendingCount = review.items.filter(
    (i) => i.status === "pending_review",
  ).length;

  return (
    <section
      aria-label="Nhận xét của giáo viên"
      className="space-y-3 rounded-[20px] border-2 border-[#b9d7fb] bg-[#eaf4ff] p-4 text-[#103458] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-black">
          Nhận xét từng mục · Lớp {review.classId}
        </h3>
        <button
          type="button"
          className={curBtnSecondary}
          disabled={busy}
          onClick={() => void reload()}
        >
          <RefreshCw size={16} aria-hidden="true" />
          <span>Tải lại nhận xét</span>
        </button>
      </div>

      {review.status === "superseded" && (
        <p role="status" className="text-sm font-bold text-[#794208]">
          Yêu cầu làm lại đã thay đổi. Hãy mở bài gốc để xem hướng dẫn mới.
        </p>
      )}
      {review.status === "resubmitted" && (
        <p role="status" className="text-sm font-bold text-[#125a9f]">
          Đã có lần nộp lại. Xem nhận xét mới ở lần nộp đó.
        </p>
      )}

      {review.items
        .filter((i) => i.history.length)
        .map((item) => {
          const latest = item.history.at(-1)!;
          const taskLabel =
            attempt.config.tasks.find((t) => t.id === item.taskId)?.label ||
            item.taskId;
          return (
            <details
              key={item.taskId}
              className="rounded-[14px] border border-[#c8d9e9] bg-white p-3.5"
              open={item.status === "needs_revision"}
            >
              <summary className="cursor-pointer font-black text-[#103458]">
                {taskLabel} ·{" "}
                {item.status === "needs_revision"
                  ? "Cần làm lại"
                  : "Giáo viên ghi nhận đạt"}
              </summary>
              <p className="mt-2 whitespace-pre-wrap text-sm font-semibold text-[#192c44]">
                {latest.comment || "Giáo viên đã ghi nhận mục này."}
              </p>
              <p className="mt-1 text-xs font-bold text-[#3d526a]">
                {latest.reviewerName} ·{" "}
                {new Date(latest.createdAt).toLocaleString("vi-VN")}
              </p>
              <details className="mt-2">
                <summary className="cursor-pointer text-xs font-extrabold text-[#125a9f]">
                  Lịch sử nhận xét ({item.history.length})
                </summary>
                {item.history.map((r) => (
                  <p
                    key={r.reviewId}
                    className="whitespace-pre-wrap border-t border-[#e4eef7] py-2 text-xs text-[#3d526a]"
                  >
                    {r.reviewerName}:{" "}
                    {r.verdict === "needs_revision"
                      ? "Cần làm lại"
                      : "Ghi nhận đạt"}{" "}
                    — {r.comment}
                  </p>
                ))}
              </details>
            </details>
          );
        })}

      {review.status === "needs_revision" &&
        !review.canResubmit &&
        pendingCount > 0 && (
          <p
            role="note"
            className="rounded-[14px] border border-[#f3d47c] bg-[#fff0ce] p-3 text-sm font-bold text-[#794208]"
          >
            Giáo viên đang tiếp tục nhận xét {pendingCount} mục còn lại. Nút nộp
            lại sẽ mở sau khi nhận xét đủ tất cả các mục.
          </p>
        )}

      {review.canResubmit && (
        <button
          type="button"
          className={curBtnPrimary}
          disabled={busy}
          onClick={() => void resubmit()}
        >
          {busy ? "Đang mở lần nộp lại…" : "Nộp lại các mục cần làm lại"}
        </button>
      )}

      <div className="space-y-1.5 text-sm font-extrabold text-[#125a9f]">
        {review.parentAttemptId && (
          <Link
            className="block underline"
            href={`/curriculum/attempts/${review.parentAttemptId}`}
          >
            Xem bài gốc và nhận xét trước
          </Link>
        )}
        {review.childAttempts?.map((child, index) => (
          <Link
            key={child.attemptId}
            className="block underline"
            href={`/curriculum/attempts/${child.attemptId}`}
          >
            Xem lần nộp lại {index + 1} ·{" "}
            {child.status === "finalized" ? "Đã nộp" : "Đang làm"}
          </Link>
        ))}
        {review.practiceId && (
          <Link
            className="block underline"
            href={`/curriculum/class-practice/${review.practiceId}`}
          >
            Về thực hành trong lớp
          </Link>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm font-bold text-[#8b2332]">
          {error}
        </p>
      )}
    </section>
  );
}
