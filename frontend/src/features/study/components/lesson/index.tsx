"use client";

import React, { useState, useEffect } from "react";
import { ArrowLeft, BookOpen } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { fetchClassById } from "@/services/classService";
import { fetchLessonById, Lesson } from "@/services/lessonService";
import Link from "next/link";

export function LessonDetail() {
  const params = useParams();
  const router = useRouter();
  const classId = Number(params.id);
  const lessonId = Number(params.lessonId);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [classFound, setClassFound] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loadData = async () => {
      setIsLoading(true);
      setLesson(null);
      setClassFound(false);
      try {
        const [foundClass, foundLesson] = await Promise.all([
          fetchClassById(classId), fetchLessonById(lessonId),
        ]);
        if (!cancelled) {
          setClassFound(Boolean(foundClass));
          setLesson(foundLesson || null);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    loadData();
    return () => { cancelled = true; };
  }, [classId, lessonId]);

  if (isLoading) return <div className="flex justify-center py-20 text-gray-500">Đang tải...</div>;

  if (!lesson || !classFound || (lesson.classroom_id && Number(lesson.classroom_id) !== classId)) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <h2 className="text-2xl font-bold text-gray-900 mb-4">Không tìm thấy bài học</h2>
        <button onClick={() => router.push(`/study/${classId}`)} className="px-6 py-2 bg-primary-600 text-white rounded-xl">
          Quay lại khóa học
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <button onClick={() => router.push(`/study/${classId}`)} className="flex items-center gap-2 text-gray-500 hover:text-primary-600 font-medium">
        <ArrowLeft size={20} /> Quay lại khóa học
      </button>
      <section className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">{lesson.name}</h1>
        {lesson.description && <p className="text-gray-600">{lesson.description}</p>}
      </section>
      <section className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <h2 className="p-4 bg-gray-50 border-b border-gray-100 font-bold text-gray-900">Nội dung bài học</h2>
        <div className="p-6 whitespace-pre-wrap break-words text-gray-700">
          {lesson.content || "Bài học chưa có nội dung."}
        </div>
      </section>
      {lesson.topic_id && (
        <Link href={`/study/${classId}/topics/${lesson.topic_id}`} className="inline-flex items-center gap-2 px-6 py-3 bg-primary-600 text-white rounded-xl font-semibold">
          <BookOpen size={20} /> Học theo chủ đề
        </Link>
      )}
    </div>
  );
}
