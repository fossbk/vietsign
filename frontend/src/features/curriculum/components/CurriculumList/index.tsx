"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  Play,
  Sparkles,
} from "lucide-react";
import CurriculumModel, {
  CurriculumLesson,
} from "@/domain/entities/Curriculum";
import { GroupLearningList } from "../GroupLearning";
import { ClassPracticeList } from "../ClassPracticeList";
import {
  LearningOverviewPanel,
  LearningState,
  LearningCount,
  useLearningOverview,
} from "../LearningOverview";
import { useCatalogMemory } from "./catalogMemory";
import { getCurriculumActivityIcon } from "./activityIcons";
import {
  curBtnHero,
  curBtnPrimary,
  curBtnSecondary,
  getGameTypeTheme,
} from "../curriculumTheme";
import { ActivityMedallion, MiniProgressPills } from "../CurriculumVisuals";

const LEVELS = [
  { code: "L1", label: "Lớp 1", active: true },
  { code: "L2", label: "Lớp 2", active: false },
  { code: "L3", label: "Lớp 3", active: false },
  { code: "L4", label: "Lớp 4", active: false },
  { code: "L5", label: "Lớp 5", active: false },
];

const TOPICS = [
  { code: "ALL", label: "Tất cả chủ đề" },
  { code: "BT", label: "Chữ cái & Số (Bản thân)" },
  { code: "GD", label: "Gia đình" },
  { code: "TH", label: "Nhà trường" },
  { code: "TN-ĐN", label: "Thiên nhiên & Đất nước" },
];

export function CurriculumList() {
  const catalogMemory = useCatalogMemory();
  const overview = useLearningOverview();
  const selectedLevel = catalogMemory.memory?.level || "L1";
  const selectedTopic = catalogMemory.memory?.topic || "ALL";
  const memoryReady = !!catalogMemory.memory;
  const setSelectedLevel = catalogMemory.setLevel;
  const setSelectedTopic = catalogMemory.setTopic;

  const [lessons, setLessons] = useState<CurriculumLesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [catalog, setCatalog] = useState<
    Array<{ code: string; totalLessons: number; availableLessons: number }>
  >([]);

  useEffect(() => {
    CurriculumModel.getCatalog()
      .then(setCatalog)
      .catch(() => {});
  }, []);

  const desiredExpanded = catalogMemory.view?.expanded || null;
  const expandedLessonCode = lessons.some(
    (l) => l.lesson_code === desiredExpanded,
  )
    ? desiredExpanded
    : null;
  const setExpandedLessonCode = catalogMemory.setExpanded;
  const [loadedFilter, setLoadedFilter] = useState("");
  const filterKey = selectedLevel + ":" + selectedTopic;
  const mounted = React.useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [lessonDetails, setLessonDetails] = useState<
    Record<string, CurriculumLesson>
  >({});
  const [loadingDetails, setLoadingDetails] = useState<Record<string, boolean>>(
    {},
  );
  const detailRequests = React.useRef(new Set<string>());

  const fetchLessonDetail = useCallback((code: string) => {
    if (detailRequests.current.has(code)) return;
    detailRequests.current.add(code);
    setDetailErrors((prev) => ({ ...prev, [code]: "" }));
    setLoadingDetails((prev) => ({ ...prev, [code]: true }));
    CurriculumModel.getLessonByCode(code)
      .then((detail) => {
        if (!mounted.current) return;
        setLessonDetails((prev) => ({ ...prev, [code]: detail }));
      })
      .catch((err) => {
        if (!mounted.current) return;
        setDetailErrors((prev) => ({
          ...prev,
          [code]:
            err?.response?.data?.message ||
            "Không tải được hoạt động. Hãy thử lại.",
        }));
        console.error("Failed to load lesson detail", err);
      })
      .finally(() => {
        detailRequests.current.delete(code);
        if (!mounted.current) return;
        setLoadingDetails((prev) => ({ ...prev, [code]: false }));
      });
  }, []);

  const handleToggleLesson = useCallback(
    (code: string) => {
      if (expandedLessonCode === code) {
        setExpandedLessonCode(null);
        return;
      }
      setExpandedLessonCode(code);
      if (!lessonDetails[code]) fetchLessonDetail(code);
    },
    [expandedLessonCode, fetchLessonDetail, lessonDetails, setExpandedLessonCode],
  );

  useEffect(() => {
    if (!memoryReady) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError("");
    let active = true;
    const params: { level?: string; topic?: string } = { level: selectedLevel };
    if (selectedTopic !== "ALL") params.topic = selectedTopic;

    CurriculumModel.getLessons(params)
      .then((list) => {
        if (!active) return;
        setLessons(list);
        setLoadedFilter(filterKey);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err?.response?.data?.message || "Không tải được danh sách bài học.",
        );
        console.error("Failed to load curriculum lessons", err);
        setLessons([]);
        setLoadedFilter(filterKey);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [memoryReady, selectedLevel, selectedTopic, reload, filterKey]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (
        active &&
        !loading &&
        loadedFilter === filterKey &&
        expandedLessonCode &&
        !lessonDetails[expandedLessonCode] &&
        !loadingDetails[expandedLessonCode] &&
        !detailErrors[expandedLessonCode]
      ) {
        fetchLessonDetail(expandedLessonCode);
      }
    });
    return () => {
      active = false;
    };
  }, [
    loading,
    loadedFilter,
    filterKey,
    expandedLessonCode,
    lessonDetails,
    loadingDetails,
    detailErrors,
    fetchLessonDetail,
  ]);

  useEffect(
    () =>
      catalogMemory.restore(
        !loading &&
          loadedFilter === filterKey &&
          !overview.loading &&
          (!expandedLessonCode ||
            !!lessonDetails[expandedLessonCode] ||
            !!detailErrors[expandedLessonCode]),
      ),
    [
      catalogMemory,
      loading,
      loadedFilter,
      filterKey,
      overview.loading,
      expandedLessonCode,
      lessonDetails,
      detailErrors,
    ],
  );

  return (
    <div
      className="curriculum-scope mx-auto max-w-6xl p-3 sm:p-5 md:p-6"
      onClickCapture={(event) => {
        const link = (event.target as HTMLElement).closest("a[href]");
        if (
          link &&
          link.getAttribute("href") !== "#" &&
          link.getAttribute("aria-disabled") !== "true" &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.shiftKey
        ) {
          catalogMemory.remember();
        }
      }}
    >
      <div className="space-y-7 rounded-[28px] border border-[#d6e5f3] bg-[#edf5fc] p-4 sm:p-6 md:p-8">
        {/* Demo-Inspired Navy Hero Banner with Floating Pastel Sign Cards */}
        <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0c345f] via-[#0f4074] to-[#114c85] p-6 text-white shadow-[0_8px_24px_rgba(12,52,95,0.2)] sm:p-8 md:p-10">
          <div
            aria-hidden="true"
            className="curriculum-hero-dots pointer-events-none absolute inset-0"
          />

          <div className="relative z-10 flex flex-col justify-between gap-8 md:flex-row md:items-center">
            <div className="max-w-xl space-y-3.5">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#bfeafa] px-3.5 py-1 text-xs font-black tracking-wide text-[#103458]">
                <Sparkles size={14} aria-hidden="true" />
                <span>Khung chương trình giáo dục phổ thông</span>
              </div>
              <h1 className="text-3xl font-black leading-[1.08] tracking-tight sm:text-4xl md:text-5xl">
                Học Ngôn Ngữ Ký Hiệu
              </h1>
              <p className="text-base font-bold leading-relaxed text-[#e2f4ff] sm:text-lg">
                Chương trình chuẩn hỗ trợ dạy và học ký hiệu dành riêng cho học
                sinh khiếm thính từ Lớp 1 đến Lớp 5.
              </p>

              <div className="pt-1">
                {overview.data?.resume ? (
                  <Link href={overview.data.resume.href} className={curBtnHero}>
                    <Play size={18} className="fill-current" aria-hidden="true" />
                    <span>Học tiếp</span>
                  </Link>
                ) : (
                  <a href="#curriculum-lessons" className={curBtnHero}>
                    <Play size={18} className="fill-current" aria-hidden="true" />
                    <span>Bắt đầu</span>
                  </a>
                )}
              </div>
            </div>

            {/* Decorative floating letter/tone tiles matching the center's demo */}
            <div
              aria-hidden="true"
              className="relative hidden h-44 w-72 shrink-0 items-center justify-center md:flex lg:w-80"
            >
              <div className="absolute h-36 w-72 -rotate-6 rounded-full border border-sky-200/20" />
              <div className="absolute h-28 w-64 rotate-6 rounded-full border border-sky-200/15" />
              <span className="absolute left-3 top-2 text-lg text-[#ffdf90]">
                ✦
              </span>
              <span className="absolute right-2 top-6 text-sm text-sky-200">
                ✦
              </span>
              <span className="absolute bottom-2 left-20 text-sm text-[#a7f3d0]">
                ✦
              </span>

              <div className="relative flex items-center">
                <div className="flex h-24 w-24 -rotate-12 items-center justify-center rounded-[20px] bg-[#e5dcff] text-3xl font-black text-[#463180] shadow-[0_8px_0_rgba(10,43,83,0.55)]">
                  Aa
                </div>
                <div className="-ml-3 z-10 flex h-24 w-24 -rotate-2 items-center justify-center rounded-[20px] bg-[#dcf8ed] text-3xl font-black text-[#105a54] shadow-[0_8px_0_rgba(10,43,83,0.55)]">
                  Bb
                </div>
                <div className="-ml-3 flex h-24 w-24 rotate-12 items-center justify-center rounded-[20px] bg-[#ffe49c] text-4xl font-black text-[#75470d] shadow-[0_8px_0_rgba(10,43,83,0.55)]">
                  <span className="block h-2.5 w-9 rotate-45 rounded-full bg-[#75470d]" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Overview & Class Practice */}
        <LearningOverviewPanel {...overview} />

        {overview.data && !overview.error && (
          <ClassPracticeList
            items={overview.data.practices}
            student={overview.data.role === "student"}
          />
        )}

        {/* Level Tabs (Lớp 1 - 5) */}
        <div
          id="curriculum-lessons"
          className="flex flex-wrap items-center gap-2.5 pb-1"
        >
          {LEVELS.map((lvl) => {
            const isSelected = selectedLevel === lvl.code;
            const cat = catalog.find((c) => c.code === lvl.code);
            const hasLessons = (cat?.totalLessons ?? 0) > 0;
            return (
              <button
                key={lvl.code}
                type="button"
                onClick={() => setSelectedLevel(lvl.code)}
                className={`whitespace-nowrap ${
                  isSelected ? curBtnPrimary : curBtnSecondary
                }`}
              >
                <Layers size={18} aria-hidden="true" />
                <span>{lvl.label}</span>
                {!hasLessons && (
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-black ${
                      isSelected
                        ? "bg-white/20 text-white"
                        : "bg-[#e5f1ff] text-[#3d526a]"
                    }`}
                  >
                    Sắp mở
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Topics Filter */}
        <div className="flex flex-wrap items-center gap-2 pb-1">
          {TOPICS.map((topic) => {
            const isSelected = selectedTopic === topic.code;
            return (
              <button
                key={topic.code}
                type="button"
                onClick={() => setSelectedTopic(topic.code)}
                className={`min-h-11 whitespace-nowrap rounded-[12px] border-2 px-4 py-2 text-sm font-extrabold transition-all focus-visible:outline-3 focus-visible:outline-[#15478b] ${
                  isSelected
                    ? "border-[#103458] bg-[#103458] text-white shadow-[0_3px_0_#071c31]"
                    : "border-[#c8d9e9] bg-white text-[#3d526a] hover:border-[#8cb5de] hover:bg-[#f4f9fe]"
                }`}
              >
                {topic.label}
              </button>
            );
          })}
        </div>

        {/* Lessons List */}
        {loading || !catalogMemory.memory || loadedFilter !== filterKey ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-[22px] border-2 border-[#c8d9e9] bg-white py-20">
            <Loader2 className="animate-spin text-[#125a9f]" size={44} />
            <p className="font-extrabold text-[#3d526a]">
              Đang tải danh sách bài học...
            </p>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="space-y-3 rounded-[22px] border-2 border-[#d6949e] bg-[#fff0f1] p-8 text-center"
          >
            <p className="font-bold text-[#8b2332]">{error}</p>
            <button
              type="button"
              className={curBtnPrimary}
              onClick={() => setReload((n) => n + 1)}
            >
              Thử lại
            </button>
          </div>
        ) : lessons.length === 0 ? (
          <div className="space-y-3 rounded-[22px] border-2 border-[#c8d9e9] bg-white p-12 text-center shadow-[0_4px_0_#d5e5f3]">
            <BookOpen size={48} className="mx-auto text-[#9bb8d6]" />
            <h3 className="text-xl font-black text-[#103458]">
              Chưa có bài học cho cấp độ này
            </h3>
            <p className="text-sm font-semibold text-[#3d526a]">
              Các bài học đang được ban biên tập xây dựng và sẽ sớm ra mắt.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {lessons.map((lesson) => {
              const isExpanded = expandedLessonCode === lesson.lesson_code;
              const currentDetail = lessonDetails[lesson.lesson_code];
              const isLoadingActivities = loadingDetails[lesson.lesson_code];
              const activities = currentDetail?.activities || [];
              const lessonOverview = overview.data?.lessons.find(
                (p) => p.lessonCode === lesson.lesson_code,
              );

              const rawDesc = (lesson.description || "").trim();
              const cleanTitle = (lesson.title || "").trim();
              const withoutTitle = rawDesc.startsWith(cleanTitle)
                ? rawDesc
                    .slice(cleanTitle.length)
                    .replace(/^[\s:–—-]+/, "")
                    .trim()
                : rawDesc;
              const cleanDesc = withoutTitle
                .replace(/\s*Đã chốt:.*$/i, "")
                .trim();

              return (
                <div
                  key={lesson.lesson_code}
                  data-lesson-code={lesson.lesson_code}
                  className={`overflow-hidden rounded-[24px] border-2 bg-white transition-all ${
                    isExpanded
                      ? "border-[#125a9f] shadow-[0_6px_0_#c6dff8]"
                      : "border-[#c8d9e9] shadow-[0_4px_0_#d5e5f3] hover:border-[#8cb5de]"
                  }`}
                >
                  {/* Lesson Header Accordion Trigger */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    aria-label={lesson.title}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleToggleLesson(lesson.lesson_code);
                      }
                    }}
                    onClick={() => handleToggleLesson(lesson.lesson_code)}
                    className="flex cursor-pointer select-none flex-col justify-between gap-4 p-5 transition-colors hover:bg-[#f4f9fe]/70 sm:p-6 md:flex-row md:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-lg bg-[#e5f1ff] px-2.5 py-1 text-xs font-black uppercase tracking-wider text-[#125a9f]">
                          {lesson.lesson_code}
                        </span>
                      </div>
                      <h3 className="text-xl font-black text-[#103458] md:text-2xl">
                        {lesson.title}
                      </h3>
                      {cleanDesc && (
                        <p className="text-sm font-semibold text-[#3d526a]">
                          {cleanDesc}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-4 self-end md:self-auto">
                      <div className="whitespace-nowrap text-right">
                        <div className="text-sm font-black text-[#103458]">
                          {(lesson.published_activities ?? 0) > 0
                            ? `${lesson.published_activities}/${lesson.total_activities ?? 0} sẵn sàng`
                            : `${lesson.total_activities ?? 0} hoạt động`}
                        </div>
                      </div>

                      {lessonOverview && (
                        <LearningCount value={lessonOverview} compact />
                      )}

                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border-2 transition-colors ${
                          isExpanded
                            ? "border-[#125a9f] bg-[#125a9f] text-white"
                            : "border-[#c8d9e9] bg-[#f4f9fe] text-[#103458]"
                        }`}
                      >
                        {isExpanded ? (
                          <ChevronUp size={20} />
                        ) : (
                          <ChevronDown size={20} />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Demo-Style Pastel Activity Grid with Official Activity Icons */}
                  {isExpanded && (
                    <div className="border-t-2 border-[#e4eef7] bg-[#f7fbff] p-5 pt-4 sm:p-6">
                      {isLoadingActivities ? (
                        <div className="flex items-center justify-center gap-3 py-8 text-sm font-bold text-[#3d526a]">
                          <Loader2
                            className="animate-spin text-[#125a9f]"
                            size={22}
                          />
                          <span>Đang tải các hoạt động...</span>
                        </div>
                      ) : detailErrors[lesson.lesson_code] ? (
                        <div
                          role="alert"
                          className="space-y-3 py-6 text-center"
                        >
                          <p className="text-sm font-bold text-[#8b2332]">
                            {detailErrors[lesson.lesson_code]}
                          </p>
                          <button
                            type="button"
                            className={curBtnSecondary}
                            onClick={() => fetchLessonDetail(lesson.lesson_code)}
                          >
                            Thử lại
                          </button>
                        </div>
                      ) : activities.length === 0 ? (
                        <p className="py-5 text-center text-sm font-bold text-[#3d526a]">
                          Bài học chưa có hoạt động nào.
                        </p>
                      ) : (
                        <div className="space-y-4">
                          {/* Section Header + Numbered Mini-Progress Pills */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-base font-black text-[#103458]">
                              Chọn hoạt động
                            </p>
                            <div className="flex items-center gap-2.5">
                              <MiniProgressPills
                                items={activities.map((a) => {
                                  const prog = overview.data?.activities.find(
                                    (item) => item.activityId === a.activity_id,
                                  )?.progress;
                                  const done =
                                    Boolean(a.is_completed) ||
                                    Boolean(
                                      prog &&
                                        [
                                          "completed",
                                          "practiced",
                                          "viewed",
                                          "reviewed",
                                        ].includes(prog.status),
                                    );
                                  return { id: a.activity_code, done };
                                })}
                              />
                              <span className="text-xs font-black text-[#3d526a]">
                                {
                                  activities.filter((a) => {
                                    const prog = overview.data?.activities.find(
                                      (item) =>
                                        item.activityId === a.activity_id,
                                    )?.progress;
                                    return (
                                      Boolean(a.is_completed) ||
                                      Boolean(
                                        prog &&
                                          [
                                            "completed",
                                            "practiced",
                                            "viewed",
                                            "reviewed",
                                          ].includes(prog.status),
                                      )
                                    );
                                  }).length
                                }
                                /{activities.length}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            {activities.map((act, idx) => {
                              const theme = getGameTypeTheme(act.game_type);
                              const activityIcon = getCurriculumActivityIcon(
                                act.activity_code,
                                act.game_type,
                                act.title,
                              );
                              const progress = overview.data?.activities.find(
                                (a) => a.activityId === act.activity_id,
                              )?.progress;
                              const isClassAssigned = Boolean(
                                progress &&
                                  (progress.isResubmission ||
                                    progress.status === "needs_revision" ||
                                    overview.data?.practices.some(
                                      (p) =>
                                        p.activity_id === act.activity_id &&
                                        p.progress?.attemptId ===
                                          progress.attemptId,
                                    )),
                              );
                              const canPlay =
                                act.readiness === "ready" ||
                                Boolean(act.can_preview);
                              const canOpen =
                                Boolean(isClassAssigned && progress?.href) ||
                                canPlay;
                              const targetHref =
                                isClassAssigned && progress?.href
                                  ? progress.href
                                  : canPlay
                                    ? `/curriculum/${encodeURIComponent(lesson.lesson_code)}/${encodeURIComponent(act.activity_code)}`
                                    : "#";
                              const displayTitle = act.title
                                .replace(/^(\d+)\.\s*/, "$1. ")
                                .replace(/\s{2,}/g, " ")
                                .trim();
                              const isDone =
                                Boolean(act.is_completed) ||
                                Boolean(
                                  progress &&
                                    [
                                      "completed",
                                      "practiced",
                                      "viewed",
                                      "reviewed",
                                    ].includes(progress.status),
                                );
                              const isInProgress = Boolean(
                                progress &&
                                  [
                                    "in_progress",
                                    "ready_to_submit",
                                    "submitted",
                                    "pending_review",
                                    "needs_revision",
                                  ].includes(progress.status),
                              );

                              return (
                                <Link
                                  key={act.activity_code}
                                  href={targetHref}
                                  aria-disabled={!canOpen}
                                  onClick={(event) => {
                                    if (!canOpen) event.preventDefault();
                                  }}
                                  className={`group flex flex-col justify-between gap-3 rounded-[21px] border-2 bg-white p-2.5 shadow-[0_4px_0_#d5e5f3] transition-all focus-visible:outline-3 focus-visible:outline-[#15478b] ${
                                    canOpen
                                      ? "border-[#c8d9e9] hover:-translate-y-1 hover:border-[#8cb5de] hover:shadow-[0_7px_0_#d5e5f3]"
                                      : "cursor-not-allowed border-[#dce7f2] opacity-65"
                                  }`}
                                >
                                  {/* Top Pastel Art Panel with Order Badge & Official Circular Artwork */}
                                  <div
                                    className={`relative flex h-36 items-center justify-center overflow-hidden rounded-[15px] ${theme.tintBg}`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`absolute left-3 top-3 flex h-8 w-8 items-center justify-center rounded-[10px] bg-white text-sm font-black shadow-sm ${theme.accentText}`}
                                    >
                                      {idx + 1}
                                    </span>
                                    <span className="absolute right-3 top-3 rounded-full bg-white/85 px-2.5 py-0.5 text-[10px] font-black text-[#3d526a]">
                                      {act.activity_code}
                                    </span>
                                    {activityIcon ? (
                                      <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-[3px] border-white bg-white p-1 shadow-[0_4px_12px_rgba(16,52,88,0.12)] transition-transform group-hover:scale-105">
                                        <Image
                                          unoptimized
                                          width={96}
                                          height={96}
                                          src={activityIcon}
                                          alt=""
                                          aria-hidden="true"
                                          className="h-full w-full object-contain mix-blend-multiply"
                                        />
                                      </div>
                                    ) : (
                                      <ActivityMedallion
                                        gameType={act.game_type}
                                        size="lg"
                                      />
                                    )}
                                  </div>

                                  {/* Lower Card Content & Circular Play / Check Status */}
                                  <div className="flex flex-1 flex-col justify-between gap-2.5 px-2 pb-1.5 pt-1">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 space-y-1">
                                        <span
                                          className={`inline-block rounded-lg px-2 py-0.5 text-[11px] font-extrabold ${theme.badgeBg}`}
                                        >
                                          {theme.shortLabel}
                                        </span>
                                        <h4
                                          className={`line-clamp-3 text-base font-black leading-snug text-[#103458] ${
                                            canOpen
                                              ? "transition-colors group-hover:text-[#125a9f]"
                                              : ""
                                          }`}
                                        >
                                          {displayTitle}
                                        </h4>
                                      </div>

                                      <span
                                        aria-hidden="true"
                                        className={`mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-transform group-hover:scale-105 ${
                                          isDone
                                            ? "bg-[#126048] text-white"
                                            : "bg-[#e5f1ff] text-[#125a9f]"
                                        }`}
                                      >
                                        {isDone ? (
                                          <Check size={17} strokeWidth={3} />
                                        ) : (
                                          <Play
                                            size={15}
                                            className="ml-0.5 fill-current"
                                          />
                                        )}
                                      </span>
                                    </div>

                                    {progress &&
                                      progress.status !== "not_started" && (
                                        <LearningState
                                          value={progress}
                                          hideStatus
                                        />
                                      )}

                                    <div className="flex items-center justify-between border-t border-[#e8f0f8] pt-2 text-xs font-extrabold">
                                      <span
                                        className={
                                          isDone
                                            ? "text-[#126048]"
                                            : isInProgress
                                              ? "text-[#125a9f]"
                                              : "text-[#3d526a]"
                                        }
                                      >
                                        {!canOpen
                                          ? "Chưa mở"
                                          : isDone
                                            ? "✓ Đã hoàn thành"
                                            : isInProgress
                                              ? "Đang học"
                                              : ""}
                                      </span>
                                      <span
                                        className={`inline-flex items-center gap-1 text-sm font-black ${
                                          canOpen
                                            ? "text-[#125a9f] transition-transform group-hover:translate-x-0.5"
                                            : "text-[#8ca5bf]"
                                        }`}
                                      >
                                        {!canOpen
                                          ? "Chưa mở"
                                          : isInProgress
                                            ? "Tiếp tục"
                                            : isDone
                                              ? "Xem lại"
                                              : "Vào học"}
                                      </span>
                                    </div>
                                  </div>
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {overview.data && !overview.error && overview.data.groups.length > 0 && (
          <GroupLearningList groups={overview.data.groups} />
        )}
      </div>
    </div>
  );
}
