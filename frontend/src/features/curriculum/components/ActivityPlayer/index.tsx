"use client";

import React, { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Home,
  Loader2,
  AlertCircle,
} from "lucide-react";
import CurriculumModel, {
  CurriculumActivity,
  CurriculumLesson,
} from "@/domain/entities/Curriculum";
import {
  FlipCardViewer,
  LineMatchingGame,
  ChoiceQuizGame,
  JigsawPuzzleGame,
  BucketDropGame,
  MemoryCardGame,
  SequenceOrderGame,
  VideoPracticeRecorder,
} from "../index";
import { curBtnPrimary, curBtnSecondary } from "../curriculumTheme";

export function ActivityPlayer() {
  const params = useParams();
  const router = useRouter();

  const lessonCode = params.lessonCode as string;
  const activityCode = params.activityCode as string;

  const [activity, setActivity] = useState<CurriculumActivity | null>(null);
  const [lesson, setLesson] = useState<CurriculumLesson | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activityCode) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);

    Promise.all([
      CurriculumModel.getActivityByCode(activityCode),
      lessonCode
        ? CurriculumModel.getLessonByCode(lessonCode)
        : Promise.resolve(null),
    ])
      .then(([actData, lessonData]) => {
        if (!active) return;
        setActivity(actData);
        if (lessonData) setLesson(lessonData);
      })
      .catch((err) => {
        if (!active) return;
        const msg =
          err?.response?.data?.message ||
          err?.message ||
          "Không tải được hoạt động.";
        setError(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activityCode, lessonCode]);

  const activities = lesson?.activities || [];
  const currentIndex = activities.findIndex(
    (a) => a.activity_code === activityCode,
  );
  const prevActivity = currentIndex > 0 ? activities[currentIndex - 1] : null;
  const nextActivity =
    currentIndex >= 0 && currentIndex < activities.length - 1
      ? activities[currentIndex + 1]
      : null;

  const handleComplete = () => {
    console.log(`Activity ${activityCode} completed!`);
  };

  if (loading) {
    return (
      <div className="curriculum-scope flex min-h-[60vh] flex-col items-center justify-center gap-4">
        <Loader2 className="animate-spin text-[#125a9f]" size={48} />
        <p className="text-lg font-extrabold text-[#3d526a]">
          Đang tải hoạt động học tập...
        </p>
      </div>
    );
  }

  if (error || !activity) {
    return (
      <div className="curriculum-scope flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#fff0f1]">
          <AlertCircle size={40} className="text-[#be3545]" />
        </div>
        <h2 className="text-xl font-black text-[#103458]">
          Không tìm thấy hoạt động
        </h2>
        <p className="text-sm font-semibold text-[#3d526a]">
          {error || "Mã hoạt động không hợp lệ hoặc đã bị gỡ bỏ."}
        </p>
        <button
          type="button"
          onClick={() => router.push("/curriculum")}
          className={curBtnPrimary}
        >
          Quay lại danh mục bài học
        </button>
      </div>
    );
  }

  const sharedGameProps = {
    activityCode,
    activity,
    onComplete: handleComplete,
    activityOrder: currentIndex >= 0 ? currentIndex + 1 : undefined,
    totalActivities: activities.length || undefined,
    nextActivityHref: nextActivity
      ? `/curriculum/${lessonCode}/${nextActivity.activity_code}`
      : undefined,
  };

  const renderGame = () => {
    switch (activity.game_type) {
      case "FlipCardViewer":
        return <FlipCardViewer key={activityCode} {...sharedGameProps} />;
      case "LineMatchingGame":
        return <LineMatchingGame key={activityCode} {...sharedGameProps} />;
      case "ChoiceQuizGame":
        return <ChoiceQuizGame key={activityCode} {...sharedGameProps} />;
      case "JigsawPuzzleGame":
        return <JigsawPuzzleGame key={activityCode} {...sharedGameProps} />;
      case "BucketDropGame":
        return <BucketDropGame key={activityCode} {...sharedGameProps} />;
      case "MemoryCardGame":
        return <MemoryCardGame key={activityCode} {...sharedGameProps} />;
      case "SequenceOrderGame":
        return <SequenceOrderGame key={activityCode} {...sharedGameProps} />;
      case "VideoPracticeRecorder":
        return (
          <VideoPracticeRecorder key={activityCode} {...sharedGameProps} />
        );
      default:
        return (
          <div className="rounded-[22px] border-2 border-[#c8d9e9] bg-white p-8 text-center font-bold text-[#3d526a]">
            Hoạt động này thuộc loại trò chơi chưa hỗ trợ:{" "}
            <b>{activity.game_type}</b>
          </div>
        );
    }
  };

  return (
    <div className="curriculum-scope mx-auto max-w-5xl p-3 sm:p-5 md:p-6">
      <div className="space-y-5 rounded-[28px] border border-[#d6e5f3] bg-[#edf5fc] p-3 sm:p-5 md:p-6">
        {/* Demo-inspired Topbar: Home "Bài học" button + Breadcrumbs + Prev/Next */}
        <div className="flex flex-col justify-between gap-3 rounded-[18px] border-2 border-[#c8d9e9] bg-white px-3.5 py-3 shadow-sm sm:flex-row sm:items-center sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => router.push("/curriculum")}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[12px] border-2 border-[#c8d9e9] bg-white px-3 text-sm font-black text-[#103458] shadow-[0_2px_0_#d5e5f3] transition-colors hover:border-[#125a9f] hover:bg-[#e5f1ff]"
              aria-label="Quay lại danh sách"
            >
              <Home size={18} className="text-[#125a9f]" aria-hidden="true" />
              <span className="hidden sm:inline">Bài học</span>
            </button>

            <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-bold sm:text-sm">
              <Link
                href="/curriculum"
                className="text-[#3d526a] hover:text-[#125a9f]"
              >
                Chương trình
              </Link>
              <span className="text-[#9bb8d6]">/</span>
              <span className="max-w-[140px] truncate text-[#3d526a] md:max-w-none">
                {lesson?.title || lessonCode}
              </span>
              <span className="text-[#9bb8d6]">/</span>
              <span className="max-w-[180px] truncate font-black text-[#125a9f]">
                {activity.title}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
            {prevActivity && (
              <button
                type="button"
                onClick={() =>
                  router.push(
                    `/curriculum/${lessonCode}/${prevActivity.activity_code}`,
                  )
                }
                className={`${curBtnSecondary} !min-h-10 !px-3 !py-1.5 !text-xs`}
              >
                <ArrowLeft size={14} aria-hidden="true" />
                <span>Hoạt động trước</span>
              </button>
            )}
            {nextActivity && (
              <button
                type="button"
                onClick={() =>
                  router.push(
                    `/curriculum/${lessonCode}/${nextActivity.activity_code}`,
                  )
                }
                className={`${curBtnPrimary} !min-h-10 !px-3 !py-1.5 !text-xs`}
              >
                <span>Hoạt động sau</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Main Game Stage */}
        <div>{renderGame()}</div>
      </div>
    </div>
  );
}
