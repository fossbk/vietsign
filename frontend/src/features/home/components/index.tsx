"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Compass,
  Gamepad2,
  GraduationCap,
  Hand,
  Layers,
  PenLine,
} from "lucide-react";
import CurriculumModel, {
  CurriculumLesson,
} from "@/domain/entities/Curriculum";
import LearningModel, {
  LearningOverview,
} from "@/domain/entities/CurriculumLearning";
import { fetchAllCourses } from "@/services/learnService";
import { fetchAllWords } from "@/services/dictionaryService";
import { DictionaryItem } from "@/data/dictionaryData";
import { SelfLearnCourse } from "@/data/selfLearnData";

interface HomeUser {
  id?: number | string;
  user_id?: number | string;
  name?: string;
  code?: string;
  role?: string;
}

const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: "Quản trị hệ thống",
  ADMIN: "Quản trị viên",
  CENTER_ADMIN: "Quản trị trung tâm",
  SCHOOL_ADMIN: "Quản trị trường",
  FACILITY_MANAGER: "Quản lý cơ sở",
  TEACHER: "Giáo viên",
  STUDENT: "Học viên",
  USER: "Thành viên",
  TEST: "Kiểm thử",
};

const QUICK_ROUTES = [
  {
    href: "/vocabularies",
    title: "Từ điển ký hiệu",
    description: "Tra cứu từ vựng kèm video minh họa",
    icon: BookOpen,
  },
  {
    href: "/practice",
    title: "Luyện tập nhận diện",
    description: "Thực hành chữ cái, từ đơn và câu",
    icon: Hand,
  },
  {
    href: "/games",
    title: "Trò chơi ôn tập",
    description: "Củng cố ký hiệu qua bài tập tương tác",
    icon: Gamepad2,
  },
  {
    href: "/study",
    title: "Lớp học của tôi",
    description: "Theo dõi bài học và bài kiểm tra lớp",
    icon: GraduationCap,
  },
];

const MANAGEMENT_ROUTES = [
  {
    href: "/grading/curriculum",
    title: "Nhận xét thực hành lớp",
    description: "Giao bài và xem clip học sinh nộp",
    icon: Compass,
  },
  {
    href: "/curriculum/editor",
    title: "Biên tập học liệu nháp",
    description: "Kiểm tra diff và rà soát bài học",
    icon: PenLine,
  },
];

function pickDailyWord(words: DictionaryItem[]): DictionaryItem | null {
  if (!words.length) return null;
  const dateStr = new Date().toISOString().split("T")[0];
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) {
    hash = (hash << 5) - hash + dateStr.charCodeAt(i);
    hash |= 0;
  }
  return words[Math.abs(hash) % words.length] || null;
}

export const Home: React.FC = () => {
  const user = useSelector(
    (state: { admin?: { user?: HomeUser | null } }) => state.admin?.user,
  );

  const [lessons, setLessons] = useState<CurriculumLesson[]>([]);
  const [overview, setOverview] = useState<LearningOverview | null>(null);
  const [coursesInProgress, setCoursesInProgress] = useState<SelfLearnCourse[]>(
    [],
  );
  const [words, setWords] = useState<DictionaryItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      CurriculumModel.getLessons({ level: "L1" }),
      LearningModel.overview(),
      fetchAllCourses(),
      fetchAllWords(),
    ]).then(([lessonsRes, overviewRes, coursesRes, wordsRes]) => {
      if (!active) return;
      if (lessonsRes.status === "fulfilled") {
        setLessons(lessonsRes.value.slice(0, 6));
      }
      if (overviewRes.status === "fulfilled") {
        setOverview(overviewRes.value);
      }
      if (coursesRes.status === "fulfilled") {
        setCoursesInProgress(
          coursesRes.value
            .filter((c) => (c.progress || 0) > 0)
            .sort((a, b) => (b.progress || 0) - (a.progress || 0))
            .slice(0, 4),
        );
      }
      if (wordsRes.status === "fulfilled") {
        setWords(wordsRes.value);
      }
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const todayLabel = useMemo(
    () =>
      new Date().toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }),
    [],
  );

  const dailyWord = useMemo(() => pickDailyWord(words), [words]);
  const roleCode = (user?.code || user?.role || "").toUpperCase();
  const roleLabel = ROLE_LABELS[roleCode] || "Không gian học tập";
  const canManageCurriculum = [
    "TEACHER",
    "ADMIN",
    "SUPER_ADMIN",
    "SCHOOL_ADMIN",
    "CENTER_ADMIN",
    "FACILITY_MANAGER",
  ].includes(roleCode);

  const summary = overview?.summary;
  const resume = overview?.resume;
  const summaryPercent = summary?.total
    ? Math.min(100, Math.round((summary.attempted / summary.total) * 100))
    : 0;

  return (
    <div className="space-y-6 font-sans text-gray-900">
      {/* Workspace Masthead */}
      <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="flex flex-col justify-between gap-6 p-6 sm:p-8 lg:col-span-8">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-wider text-gray-500">
                <span>{todayLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="text-primary-700 font-semibold">
                  {roleLabel}
                </span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-gray-900 sm:text-3xl">
                Xin chào, {user?.name || "bạn"}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-gray-600 sm:text-base">
                Truy cập thẳng vào bài học ký hiệu Lớp 1, bài thực hành lớp được
                giao và kho từ điển minh họa theo từng chủ đề.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/curriculum"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-700"
              >
                <span>Vào Chương trình ký hiệu</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link
                href="/vocabularies"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
              >
                <BookOpen size={16} aria-hidden="true" />
                <span>Tra cứu từ điển</span>
              </Link>
            </div>
          </div>

          <div className="flex items-center justify-center border-t border-gray-200 bg-gray-50/70 p-6 lg:col-span-4 lg:border-l lg:border-t-0">
            <Image
              src="/images/logo/cung-hoc-ngon-ngu-ki-hieu.jpg"
              alt="Cùng học Ngôn ngữ kí hiệu"
              width={1024}
              height={341}
              unoptimized
              priority
              className="h-auto w-full max-w-[340px] object-contain mix-blend-multiply"
            />
          </div>
        </div>
      </section>

      {/* Main Asymmetrical Two-Zone Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Primary Column: Curriculum & Active Learning */}
        <div className="space-y-6 lg:col-span-8">
          {/* Active Resume / Assigned Class Practices */}
          {resume && (
            <section className="rounded-2xl border border-primary-200 bg-primary-50/40 p-5">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary-700">
                    {resume.scope === "class"
                      ? "Bài thực hành trong lớp"
                      : "Phiên đang làm dở"}
                  </p>
                  <h2 className="text-lg font-bold text-gray-900">
                    {resume.title}
                    {resume.className ? ` · ${resume.className}` : ""}
                  </h2>
                  <p className="text-sm text-gray-600 tabular-nums">
                    Đã hoàn thành {resume.done}/{resume.required} mục
                    {resume.nextTaskLabel
                      ? ` · Mục tiếp theo: ${resume.nextTaskLabel}`
                      : ""}
                  </p>
                </div>
                <Link
                  href={resume.href}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-primary-700"
                >
                  <span>Tiếp tục</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
            </section>
          )}

          {/* Curriculum Index (Real B1-B5+ Lessons) */}
          <section className="rounded-2xl border border-gray-200 bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-gray-900 sm:text-lg">
                  Chương trình ký hiệu — Lớp 1
                </h2>
                <p className="text-xs text-gray-500">
                  Danh sách bài học hiện hành và trạng thái học liệu
                </p>
              </div>
              <Link
                href="/curriculum"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary-700 hover:text-primary-800"
              >
                <span>Mở toàn bộ</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>

            {!loaded ? (
              <div className="space-y-3 p-5">
                {[1, 2, 3].map((item) => (
                  <div
                    key={item}
                    className="h-14 animate-pulse rounded-xl bg-gray-100"
                  />
                ))}
              </div>
            ) : lessons.length > 0 ? (
              <div className="divide-y divide-gray-100">
                {lessons.map((lesson) => {
                  const total = lesson.total_activities ?? 0;
                  const readyCount = lesson.published_activities ?? 0;
                  const isReady = lesson.readiness === "ready";
                  return (
                    <Link
                      key={lesson.lesson_code}
                      href="/curriculum"
                      className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-gray-50"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-xs font-semibold text-gray-500">
                            {lesson.lesson_code}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              isReady ? "text-primary-700" : "text-amber-700"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isReady ? "bg-primary-600" : "bg-amber-500"
                              }`}
                              aria-hidden="true"
                            />
                            {isReady ? "Sẵn sàng học" : "Đang biên soạn"}
                          </span>
                        </div>
                        <p className="truncate font-semibold text-gray-900">
                          {lesson.title}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-3 text-right">
                        <span className="text-xs font-medium text-gray-500 tabular-nums">
                          {readyCount}/{total} hoạt động
                        </span>
                        <ArrowRight
                          size={16}
                          className="text-gray-400"
                          aria-hidden="true"
                        />
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-3 p-5 sm:flex-row sm:items-center">
                <p className="text-sm text-gray-600">
                  Vào trang Chương trình để xem đầy đủ các cấp lớp và bài học
                  ký hiệu.
                </p>
                <Link
                  href="/curriculum"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-700 hover:underline"
                >
                  <Layers size={15} aria-hidden="true" />
                  <span>Đi tới Chương trình</span>
                </Link>
              </div>
            )}
          </section>

          {/* Self-learn Courses In Progress (only rendered when real data exists) */}
          {coursesInProgress.length > 0 && (
            <section className="rounded-2xl border border-gray-200 bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-5 py-4">
                <h2 className="text-base font-bold text-gray-900 sm:text-lg">
                  Khóa tự học đang theo
                </h2>
                <Link
                  href="/learn"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary-700 hover:text-primary-800"
                >
                  <span>Tất cả khóa học</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </div>
              <div className="divide-y divide-gray-100">
                {coursesInProgress.map((course) => (
                  <Link
                    key={course.id}
                    href={`/learn/${course.id}`}
                    className="flex flex-col justify-between gap-3 px-5 py-4 transition-colors hover:bg-gray-50 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-gray-500">
                        {course.level}
                      </p>
                      <p className="truncate font-semibold text-gray-900">
                        {course.title}
                      </p>
                      {course.subtitle && (
                        <p className="truncate text-xs text-gray-500">
                          {course.subtitle}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="w-24 overflow-hidden rounded-full bg-gray-100 h-1.5">
                        <div
                          className="h-full rounded-full bg-primary-600"
                          style={{ width: `${course.progress || 0}%` }}
                        />
                      </div>
                      <span className="w-10 text-right text-xs font-semibold text-gray-700 tabular-nums">
                        {course.progress || 0}%
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Contextual Right Rail */}
        <aside className="space-y-6 lg:col-span-4">
          {/* Real Curriculum Progress Summary */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5">
            <h2 className="text-base font-bold text-gray-900">
              Tiến độ chương trình
            </h2>
            {summary ? (
              <div className="mt-4 space-y-4">
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between text-sm">
                    <span className="text-gray-600">Hoạt động đã học</span>
                    <span className="font-bold text-gray-900 tabular-nums">
                      {summary.attempted}/{summary.total}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full bg-primary-600 transition-all"
                      style={{ width: `${summaryPercent}%` }}
                    />
                  </div>
                </div>
                <dl className="divide-y divide-gray-100 border-t border-gray-100 text-sm">
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-600">Đã hoàn thành</dt>
                    <dd className="font-semibold text-gray-900 tabular-nums">
                      {(summary.officialCompleted || 0) + (summary.statuses?.practiced || 0) + (summary.statuses?.viewed || 0) + (summary.statuses?.reviewed || 0)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-gray-600">Bài thực hành lớp</dt>
                    <dd className="font-semibold text-gray-900 tabular-nums">
                      {overview?.practices?.length ?? 0}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <p className="mt-2 text-sm text-gray-500">
                {loaded
                  ? "Số liệu học tập sẽ hiển thị sau khi bạn bắt đầu một hoạt động trong Chương trình ký hiệu."
                  : "Đang tải tiến độ thực tế…"}
              </p>
            )}
          </section>

          {/* Word of the Day (Real dictionary data) */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-gray-900">
                Ký hiệu hôm nay
              </h2>
              <Calendar
                size={16}
                className="text-gray-400"
                aria-hidden="true"
              />
            </div>

            {dailyWord ? (
              <div className="mt-3 space-y-3">
                <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
                  <p className="text-xs font-medium text-gray-500">
                    {dailyWord.category}
                  </p>
                  <p className="mt-1 text-xl font-bold text-gray-900">
                    {dailyWord.word}
                  </p>
                  {dailyWord.description && (
                    <p className="mt-1.5 line-clamp-2 text-sm text-gray-600">
                      {dailyWord.description}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-between text-sm">
                  <Link
                    href={`/vocabularies/${dailyWord.id}`}
                    className="font-semibold text-primary-700 hover:underline"
                  >
                    Xem ký hiệu mẫu →
                  </Link>
                  <Link
                    href="/daily-signs"
                    className="text-gray-500 hover:text-gray-800"
                  >
                    Xem thêm
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                <p className="text-sm text-gray-600">
                  Học một từ vựng ký hiệu mới mỗi ngày cùng video minh họa trực
                  quan.
                </p>
                <Link
                  href="/daily-signs"
                  className="inline-flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline"
                >
                  <span>Mở Ký hiệu mỗi ngày</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            )}
          </section>

          {/* Tool Directory */}
          <section className="rounded-2xl border border-gray-200 bg-white">
            <div className="border-b border-gray-200 px-5 py-3.5">
              <h2 className="text-base font-bold text-gray-900">
                Công cụ học tập
              </h2>
            </div>
            <div className="divide-y divide-gray-100">
              {[...QUICK_ROUTES, ...(canManageCurriculum ? MANAGEMENT_ROUTES : [])].map((item) => {
                const Icon = item.icon;
                const extra =
                  item.href === "/vocabularies" && words.length > 0
                    ? `${words.length} mục từ`
                    : null;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-gray-50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Icon
                        size={18}
                        className="shrink-0 text-gray-500"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-gray-500">
                          {extra || item.description}
                        </p>
                      </div>
                    </div>
                    <ArrowRight
                      size={15}
                      className="shrink-0 text-gray-400"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
