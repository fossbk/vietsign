"use client";

import Link from "next/link";
import type { ClassPractice } from "@/domain/entities/CurriculumReview";
import type { LearningProgress } from "@/domain/entities/CurriculumLearning";
import { LearningState } from "../LearningOverview";
import { curBtnPrimary } from "../curriculumTheme";

export function ClassPracticeList({
  items,
  student,
}: {
  items: Array<ClassPractice & { progress: LearningProgress | null }>;
  student: boolean;
}) {
  if (!items.length) return null;
  return (
    <section
      aria-label="Thực hành trong lớp"
      className="space-y-3.5 rounded-[22px] border-2 border-[#b9d7fb] bg-[#e3f0ff] p-5 shadow-[0_4px_0_#cbe1fb]"
    >
      <div>
        <h2 className="text-xl font-black text-[#103458]">
          Thực hành trong lớp
        </h2>
        <p className="text-sm font-semibold text-[#3d526a]">
          Các lượt nháp do giáo viên giao, được giữ theo phiên bản nội dung.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((p) => (
          <article
            key={p.practice_id}
            className="flex flex-col justify-between gap-2.5 rounded-[18px] border-2 border-[#c8d9e9] bg-white p-4 shadow-sm"
          >
            <div className="space-y-1.5">
              <p className="text-xs font-black uppercase tracking-wide text-[#125a9f]">
                {p.class_name}
                {!p.group_code && <> · {p.lesson_code}</>}
              </p>
              <p className="text-base font-black text-[#103458]">{p.title}</p>
              {p.group_code && (
                <p className="text-xs font-bold text-[#3d526a]">
                  {p.activity_code.includes(".C.")
                    ? "Phạm vi thực hành: các câu"
                    : `Vai thực hành: ${p.practice_speaker || "Toàn bộ vai"}`}
                </p>
              )}
              {p.progress && <LearningState value={p.progress} />}
            </div>
            <Link
              className={`${curBtnPrimary} w-full`}
              href={
                student
                  ? p.progress?.href ||
                    `/curriculum/class-practice/${p.practice_id}`
                  : "/grading/curriculum"
              }
            >
              {student
                ? p.progress?.attemptId
                  ? "Mở lượt đã lưu"
                  : "Mở thực hành lớp"
                : "Xem bài chờ nhận xét"}
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}
