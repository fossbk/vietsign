"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Model, {
  CurriculumGroup,
  CurriculumGroupDetail,
} from "@/domain/entities/Curriculum";
import { CompoundLearning } from "../AttemptGame/CompoundLearning";
import { AttemptGame } from "../AttemptGame";
import { errorMessage } from "../AttemptGame/useCurriculumAttempt";
import LearningModel, {
  LearningCounts,
} from "@/domain/entities/CurriculumLearning";
import { LearningCount } from "../LearningOverview";
import { curBtnPrimary, curBtnSecondary } from "../curriculumTheme";

export function GroupLearningList({
  groups: supplied,
}: {
  groups?: Array<CurriculumGroup & LearningCounts>;
}) {
  const [groups, setGroups] = useState<CurriculumGroup[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (supplied) return;
    let active = true;
    void LearningModel.overview()
      .then((r) => {
        if (active) setGroups(r.groups);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [supplied]);
  const visible = supplied || groups;

  return (
    <section
      aria-label="Câu và hội thoại theo nhóm"
      className="space-y-3.5 rounded-[22px] border-2 border-[#c8d9e9] bg-white p-5 shadow-[0_4px_0_#d5e5f3]"
    >
      <div>
        <h2 className="text-xl font-black text-[#103458]">
          Câu và hội thoại theo nhóm B1–B10
        </h2>
        <p className="text-sm font-semibold text-[#3d526a]">
          Nội dung đang biên soạn. Học sinh vào lượt thực hành do giáo viên giao
          trong lớp.
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm font-bold text-[#8b2332]">
          {error}
        </p>
      )}
      {!visible && !error && (
        <p role="status" className="text-sm font-bold text-[#125a9f]">
          Đang tải nhóm…
        </p>
      )}
      <div className="grid gap-3.5 sm:grid-cols-2">
        {visible?.map((g) => (
          <article
            key={g.group_code}
            className="space-y-2 rounded-[18px] border-2 border-[#dce9f6] bg-[#f8fbff] p-4"
          >
            <h3 className="text-base font-black text-[#103458]">{g.title}</h3>
            <p className="text-xs font-extrabold text-[#125a9f]">
              {g.variants} phương án nháp · Chờ duyệt D07
            </p>
            {"statuses" in g && (
              <LearningCount value={g as CurriculumGroup & LearningCounts} />
            )}
            <p className="text-xs font-semibold text-[#3d526a]">
              Các phương án chưa được coi là yêu cầu hoàn thành chính thức.
            </p>
            {g.can_preview && (
              <Link
                href={`/curriculum/groups/${g.group_code}`}
                className="inline-block min-h-11 py-2 text-sm font-extrabold text-[#125a9f] underline"
              >
                Đối chiếu {g.title}
              </Link>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export function GroupLearningDetail({ groupCode }: { groupCode: string }) {
  const [group, setGroup] = useState<CurriculumGroupDetail | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    let active = true;
    void Model.getGroup(groupCode)
      .then((r) => {
        if (active) setGroup(r);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [groupCode]);

  const variant = group?.variants.find((v) => v.activityCode === selected);

  return (
    <main className="curriculum-scope mx-auto max-w-5xl space-y-5 p-4">
      <Link
        href="/curriculum"
        className="inline-block font-extrabold text-[#125a9f] underline"
      >
        Về chương trình ký hiệu
      </Link>
      <h1 className="text-2xl font-black text-[#103458]">
        {group?.title || "Câu và hội thoại theo nhóm"}
      </h1>
      {error && (
        <p role="alert" className="font-bold text-[#8b2332]">
          {error}
        </p>
      )}
      {!group && !error && (
        <p role="status" className="font-bold text-[#125a9f]">
          Đang tải nội dung…
        </p>
      )}
      {group && (
        <>
          <p
            role="note"
            className="rounded-[16px] border border-[#b9d7fb] bg-[#e5f1ff] p-4 text-sm font-semibold text-[#103458]"
          >
            F: câu; G/H: hội thoại. Các phương án nguồn và đề xuất giữ riêng,
            chưa có phương án chính thức. Chọn phương án để đối chiếu; giao thử
            cho lớp tại trang nhận xét.
          </p>
          <label className="block font-black text-[#103458]">
            Phương án nháp
            <select
              aria-label="Phương án nháp"
              value={selected}
              onChange={(e) => {
                setSelected(e.target.value);
                setPreview(false);
              }}
              className="mt-2 min-h-12 w-full rounded-[13px] border-2 border-[#c8d9e9] bg-white p-3 font-bold text-[#103458]"
            >
              <option value="">Chọn phương án để đối chiếu</option>
              {group.variants.map((v) => (
                <option key={v.activityCode} value={v.activityCode}>
                  {v.title}
                  {v.assignable ? "" : " · Chỉ xem để duyệt"}
                </option>
              ))}
            </select>
          </label>
          {variant && (
            <section key={variant.activityCode} className="space-y-4">
              <p className="text-sm font-bold text-[#3d526a]">
                Phiên bản {variant.versionId} ·{" "}
                {variant.assignable
                  ? "Có thể giao thử ở trạng thái nháp"
                  : "Chưa đủ điều kiện giao thực hành"}
              </p>
              <CompoundLearning content={variant.source} />
              <details className="rounded-[18px] border-2 border-[#c8d9e9] bg-white p-4">
                <summary className="min-h-11 cursor-pointer font-black text-[#103458]">
                  Đối chiếu nguyên văn cột {variant.sourceColumn}
                </summary>
                <pre className="whitespace-pre-wrap break-words font-sans text-sm text-[#192c44]">
                  {variant.source.sourceRaw}
                </pre>
                {variant.source.notes?.map((n, i) => (
                  <p
                    key={i}
                    className="mt-3 rounded-xl bg-[#fff0ce] p-3 text-sm font-bold text-[#794208]"
                  >
                    Ghi chú dòng {n.sourceLine}: {n.text}
                  </p>
                ))}
              </details>
              {variant.assignable ? (
                <button
                  type="button"
                  className={preview ? curBtnSecondary : curBtnPrimary}
                  onClick={() => setPreview((p) => !p)}
                >
                  {preview ? "Đóng lượt xem thử" : "Mở lượt xem thử"}
                </button>
              ) : (
                <p
                  role="note"
                  className="rounded-xl bg-[#fff0ce] p-3 text-sm font-bold text-[#794208]"
                >
                  Cần chốt lời thoại/người nói trước khi quay. Nội dung được giữ
                  nguyên để duyệt.
                </p>
              )}
              {preview && (
                <AttemptGame
                  key={variant.activityCode}
                  activityCode={variant.activityCode}
                />
              )}
              <Link
                href="/grading/curriculum"
                className="block min-h-11 py-3 font-extrabold text-[#125a9f] underline"
              >
                Giao thực hành nháp cho lớp
              </Link>
            </section>
          )}
        </>
      )}
    </main>
  );
}
