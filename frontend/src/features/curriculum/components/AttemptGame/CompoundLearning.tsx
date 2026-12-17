"use client";

import type { CompoundContent } from "@/domain/entities/Curriculum";
import { LearningItemRenderer } from "./LearningItemRenderer";

export function CompoundLearning({
  content,
  taskIds,
}: {
  content: CompoundContent;
  taskIds?: string[];
}) {
  return (
    <section
      aria-label="Toàn bộ nội dung nhóm"
      className="space-y-4 rounded-[20px] border-2 border-[#c8d9e9] bg-white p-4 sm:p-5"
    >
      <h2 className="text-xl font-black text-[#103458]">
        {content.kind === "dialogue"
          ? "Toàn bộ hội thoại"
          : "Các câu trong nhóm"}{" "}
        · {content.variantCode}
      </h2>
      <p className="rounded-[14px] border border-[#f3d47c] bg-[#fff0ce] p-3 text-sm font-bold text-[#794208]">
        Phương án nháp chờ duyệt D07. Chưa có video mẫu câu/hội thoại đã xác
        minh.
      </p>
      {content.practiceSpeaker && (
        <p
          role="note"
          className="rounded-xl bg-[#e5f1ff] px-3.5 py-2 text-sm font-black text-[#125a9f]"
        >
          Vai được giao: {content.practiceSpeaker}. Các vai khác giữ lại để theo
          dõi hội thoại.
        </p>
      )}
      <details className="rounded-[14px] border border-[#dce9f6] bg-[#f4f9fe] p-3">
        <summary className="min-h-11 cursor-pointer font-black text-[#103458]">
          Xem mẫu toàn phần
        </summary>
        <div className="mt-2">
          <LearningItemRenderer value={content.model} />
        </div>
      </details>
      <ol className="space-y-2.5">
        {content.units.map((unit) => {
          const isContext = taskIds && !taskIds.includes(unit.id);
          return (
            <li
              key={unit.id}
              className={`rounded-[14px] border-2 p-3.5 ${
                isContext
                  ? "border-[#dce9f6] bg-[#f8fbff]"
                  : "border-[#b9d7fb] bg-[#eef6ff]"
              }`}
            >
              <p className="text-xs font-extrabold uppercase tracking-wide text-[#3d526a]">
                {content.kind === "dialogue"
                  ? `Lượt ${unit.order} · ${unit.speaker || "Chưa xác định người nói"}`
                  : `Câu ${unit.order}`}
                {isContext ? " · Ngữ cảnh" : ""}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-lg font-bold text-[#103458]">
                {unit.text}
              </p>
              {unit.blockedReason && (
                <p role="note" className="mt-1 text-xs font-bold text-[#794208]">
                  {unit.blockedReason}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
