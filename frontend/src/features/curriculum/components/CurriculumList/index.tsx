"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BookOpen,
  Play,
  ChevronDown,
  ChevronUp,
  Loader2,
  Sparkles,
  Layers,
  Link2,
  CircleHelp,
  Puzzle,
  Inbox,
  Grid2x2,
  ListOrdered,
  Video,
  Gamepad2,
  type LucideIcon,
} from "lucide-react";
import CurriculumModel, { CurriculumLesson } from "@/domain/entities/Curriculum";
import {GroupLearningList} from '../GroupLearning';
import {ClassPracticeList} from '../ClassPracticeList';
import {LearningOverviewPanel,LearningState,LearningCount,useLearningOverview} from '../LearningOverview';
import {useCatalogMemory} from './catalogMemory';
import {getCurriculumActivityIcon} from './activityIcons';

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

const GAME_TYPE_LABELS: Record<string, { label: string; icon: LucideIcon; color: string }> = {
  FlipCardViewer: { label: "Thẻ lật thông minh", icon: Layers, color: "bg-blue-50 text-blue-700 border-blue-200" },
  LineMatchingGame: { label: "Nối ký hiệu - từ", icon: Link2, color: "bg-purple-50 text-purple-700 border-purple-200" },
  ChoiceQuizGame: { label: "Trắc nghiệm ký hiệu", icon: CircleHelp, color: "bg-amber-50 text-amber-700 border-amber-200" },
  JigsawPuzzleGame: { label: "Ghép hình ký hiệu", icon: Puzzle, color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  BucketDropGame: { label: "Kéo thả vào giỏ", icon: Inbox, color: "bg-orange-50 text-orange-700 border-orange-200" },
  MemoryCardGame: { label: "Lật thẻ tìm cặp", icon: Grid2x2, color: "bg-pink-50 text-pink-700 border-pink-200" },
  SequenceOrderGame: { label: "Sắp xếp theo thứ tự", icon: ListOrdered, color: "bg-cyan-50 text-cyan-700 border-cyan-200" },
  VideoPracticeRecorder: { label: "Quay video thực hành", icon: Video, color: "bg-rose-50 text-rose-700 border-rose-200" },
};

export function CurriculumList() {
  const catalogMemory=useCatalogMemory(),overview=useLearningOverview();
  const selectedLevel=catalogMemory.memory?.level||'L1',selectedTopic=catalogMemory.memory?.topic||'ALL';
  const memoryReady=!!catalogMemory.memory;
  const setSelectedLevel=catalogMemory.setLevel,setSelectedTopic=catalogMemory.setTopic;
  const [lessons, setLessons] = useState<CurriculumLesson[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [detailErrors, setDetailErrors] = useState<Record<string,string>>({});
  const [catalog, setCatalog] = useState<Array<{code:string;totalLessons:number;availableLessons:number}>>([]);
  useEffect(()=>{CurriculumModel.getCatalog().then(setCatalog).catch(()=>{});},[]);

  // Map of expanded lesson codes to show activity lists
  const desiredExpanded=catalogMemory.view?.expanded||null;
  const expandedLessonCode=lessons.some(l=>l.lesson_code===desiredExpanded)?desiredExpanded:null;
  const setExpandedLessonCode=catalogMemory.setExpanded;
  const [loadedFilter,setLoadedFilter]=useState('');
  const filterKey=selectedLevel+':'+selectedTopic;
  const mounted=React.useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const [lessonDetails, setLessonDetails] = useState<Record<string, CurriculumLesson>>({});
  const [loadingDetails, setLoadingDetails] = useState<Record<string, boolean>>({});

  const detailRequests = React.useRef(new Set<string>());

  const fetchLessonDetail = useCallback((code: string) => {
    if (detailRequests.current.has(code)) return;
    detailRequests.current.add(code);
    setDetailErrors(prev=>({...prev,[code]:''}));
    setLoadingDetails((prev) => ({ ...prev, [code]: true }));
    CurriculumModel.getLessonByCode(code)
      .then((detail) => {
        if(!mounted.current)return;
        setLessonDetails((prev) => ({ ...prev, [code]: detail }));
      })
      .catch((err) => {
        if(!mounted.current)return;
        setDetailErrors(prev=>({...prev,[code]:err?.response?.data?.message || 'Không tải được hoạt động. Hãy thử lại.'}));
        console.error("Failed to load lesson detail", err);
      })
      .finally(() => {
        detailRequests.current.delete(code);
        if(!mounted.current)return;
        setLoadingDetails((prev) => ({ ...prev, [code]: false }));
      });
  }, []);

  const handleToggleLesson = useCallback((code: string) => {
    if (expandedLessonCode === code) {
      setExpandedLessonCode(null);
      return;
    }
    setExpandedLessonCode(code);
    if (!lessonDetails[code]) fetchLessonDetail(code);
  }, [expandedLessonCode, fetchLessonDetail, lessonDetails, setExpandedLessonCode]);

  // Fetch lessons
  useEffect(() => {
    if(!memoryReady)return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError('');
    let active=true;
    const params: { level?: string; topic?: string } = { level: selectedLevel };
    if (selectedTopic !== "ALL") params.topic = selectedTopic;

    CurriculumModel.getLessons(params)
      .then((list) => {
        if(!active)return;
        setLessons(list);
        setLoadedFilter(filterKey);
      })
      .catch((err) => {
        if(!active)return;
        setError(err?.response?.data?.message || 'Không tải được danh sách bài học.');
        console.error("Failed to load curriculum lessons", err);
        setLessons([]);
        setLoadedFilter(filterKey);
      })
      .finally(() => {if(active)setLoading(false);});
    return ()=>{active=false;};
  }, [memoryReady, selectedLevel, selectedTopic, reload, filterKey]);

  useEffect(()=>{let active=true;queueMicrotask(()=>{if(active&&!loading&&loadedFilter===filterKey&&expandedLessonCode&&!lessonDetails[expandedLessonCode]&&!loadingDetails[expandedLessonCode]&&!detailErrors[expandedLessonCode])fetchLessonDetail(expandedLessonCode);});return()=>{active=false;};},[loading,loadedFilter,filterKey,expandedLessonCode,lessonDetails,loadingDetails,detailErrors,fetchLessonDetail]);
  useEffect(()=>catalogMemory.restore(!loading&&loadedFilter===filterKey&&!overview.loading&&(!expandedLessonCode||!!lessonDetails[expandedLessonCode]||!!detailErrors[expandedLessonCode])),[catalogMemory,loading,loadedFilter,filterKey,overview.loading,expandedLessonCode,lessonDetails,detailErrors]);

  return (
    <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-8" onClickCapture={event=>{const link=(event.target as HTMLElement).closest('a[href]');if(link&&link.getAttribute('href')!=='#'&&link.getAttribute('aria-disabled')!=='true'&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey)catalogMemory.remember();}}>
      {/* Header Banner */}
      <div className="relative overflow-hidden bg-white border border-gray-100 rounded-3xl p-6 md:p-8 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="relative z-10 max-w-2xl space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-primary-50 border border-primary-100 text-primary-700 rounded-full text-xs font-bold uppercase tracking-wider">
              <Sparkles size={14} /> Khung chương trình giáo dục phổ thông
            </div>
            <h1 className="text-3xl md:text-4xl font-black tracking-tight text-gray-900">
              Học Ngôn Ngữ Ký Hiệu
            </h1>
            <p className="text-gray-600 text-sm md:text-base leading-relaxed">
              Chương trình chuẩn hỗ trợ dạy và học ký hiệu dành riêng cho học sinh khiếm thính từ Lớp 1 đến Lớp 5.
            </p>
          </div>
          <div className="hidden md:flex shrink-0 items-center justify-end">
            <Image
              src="/images/logo/cung-hoc-ngon-ngu-ki-hieu.jpg"
              alt="Cùng học Ngôn ngữ kí hiệu"
              width={1024}
              height={341}
              unoptimized
              className="w-full max-w-[280px] h-auto object-contain mix-blend-multiply"
            />
          </div>
        </div>
      </div>

      {/* Level Tabs (Lớp 1 - 5) */}
      <LearningOverviewPanel {...overview}/>
      {overview.data&&!overview.error&&['teacher','admin','super_admin'].includes(overview.data.role)&&<Link href="/curriculum/editor" className="inline-block min-h-11 py-3 font-bold text-primary-700 hover:text-primary-800 underline">Biên tập chương trình nháp</Link>}
      {overview.data&&!overview.error&&<ClassPracticeList items={overview.data.practices} student={overview.data.role==='student'}/>}
      <div className="flex flex-wrap items-center gap-2 pb-2">
        {LEVELS.map((lvl) => {
          const isSelected = selectedLevel === lvl.code;
          const cat = catalog.find(c => c.code === lvl.code);
          const hasReady = (cat?.availableLessons ?? 0) > 0;
          const hasDraft = !hasReady && (cat?.totalLessons ?? 0) > 0;
          return (
            <button
              key={lvl.code}
              onClick={() => setSelectedLevel(lvl.code)}
              className={`flex items-center gap-2 px-5 py-3 rounded-2xl font-black text-base whitespace-nowrap transition-all select-none focus-visible:outline-2 focus-visible:outline-primary-600 ${
                isSelected
                  ? "bg-primary-600 text-white shadow-lg shadow-primary-200 ring-2 ring-primary-200"
                  : "bg-white text-gray-600 hover:bg-gray-50 border border-gray-200"
              }`}
            >
              <Layers size={18} />
              {lvl.label}
              {!hasReady && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full ml-1 ${
                  hasDraft
                    ? isSelected ? "bg-amber-400/30 text-white" : "bg-amber-100 text-amber-800"
                    : isSelected ? "bg-white/20 text-white" : "bg-gray-100 text-gray-600"
                }`}>
                  {hasDraft ? "Đang biên soạn" : "Sắp mở"}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Topics Filter */}
      <div className="flex flex-wrap items-center gap-2 pb-2">
        {TOPICS.map((topic) => {
          const isSelected = selectedTopic === topic.code;
          return (
            <button
              key={topic.code}
              onClick={() => setSelectedTopic(topic.code)}
              className={`px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all ${
                isSelected
                  ? "bg-gray-900 text-white shadow"
                  : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"
              }`}
            >
              {topic.label}
            </button>
          );
        })}
      </div>

      {/* Lessons List */}
      {loading||!catalogMemory.memory||loadedFilter!==filterKey ? (
        <div className="flex flex-col items-center justify-center py-24 gap-4">
          <Loader2 className="animate-spin text-primary-600" size={48} />
          <p className="text-gray-500 font-medium">Đang tải danh sách bài học...</p>
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50/40 p-8 text-center space-y-3"><p className="text-red-800 font-medium">{error}</p><button className="min-h-11 rounded-xl border border-red-300 bg-white px-5 py-2.5 text-sm font-bold text-red-700 hover:bg-red-50 transition-colors" onClick={()=>setReload(n=>n+1)}>Thử lại</button></div>
      ) : lessons.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-3xl border border-gray-100 shadow-sm space-y-3">
          <BookOpen size={48} className="mx-auto text-gray-300" />
          <h3 className="text-xl font-bold text-gray-800">Chưa có bài học cho cấp độ này</h3>
          <p className="text-gray-500 text-sm">Các bài học đang được ban biên tập xây dựng và sẽ sớm ra mắt.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {lessons.map((lesson) => {
            const isExpanded = expandedLessonCode === lesson.lesson_code;
            const currentDetail = lessonDetails[lesson.lesson_code];
            const isLoadingActivities = loadingDetails[lesson.lesson_code];
            const activities = currentDetail?.activities || [];

            return (
              <div
                key={lesson.lesson_code}
                data-lesson-code={lesson.lesson_code}
                className="bg-white rounded-3xl border border-gray-100 shadow-sm hover:shadow-md transition-all overflow-hidden"
              >
                {/* Lesson Header Accordion Trigger */}
                <div
                  role="button" tabIndex={0} aria-expanded={isExpanded} aria-label={lesson.title}
                  onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();handleToggleLesson(lesson.lesson_code);}}}
                  onClick={() => handleToggleLesson(lesson.lesson_code)}
                  className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-pointer select-none hover:bg-gray-50/50 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black text-primary-600 uppercase tracking-wider bg-primary-50 px-2.5 py-1 rounded-lg">
                        {lesson.lesson_code}
                      </span>
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${lesson.readiness === "ready" ? "text-emerald-700 bg-emerald-50 border-emerald-200" : "text-amber-800 bg-amber-50 border-amber-200"}`}>
                        {lesson.readiness === "ready" ? "Sẵn sàng học" : "Đang biên soạn"}
                      </span>
                    </div>
                    <h3 className="text-xl md:text-2xl font-black text-gray-900">
                      {lesson.title}
                    </h3>
                    {(() => {
                      const rawDesc = (lesson.description || "").trim();
                      const cleanTitle = (lesson.title || "").trim();
                      const trimmed = rawDesc.startsWith(cleanTitle)
                        ? rawDesc.slice(cleanTitle.length).replace(/^[\s:–—-]+/, "").trim()
                        : rawDesc;
                      return trimmed ? <p className="text-gray-500 text-sm">{trimmed}</p> : null;
                    })()}
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-4 self-end md:self-auto">
                    <div className="text-right whitespace-nowrap">
                      <span className="text-xs text-gray-400 font-bold uppercase">Hoạt động</span>
                      <div className="text-base font-black text-gray-800">
                        {lesson.published_activities ?? 0}/{lesson.total_activities ?? 0} sẵn sàng
                      </div>
                    </div>

                    {overview.data?.lessons.find(p=>p.lessonCode===lesson.lesson_code)&&<LearningCount value={overview.data.lessons.find(p=>p.lessonCode===lesson.lesson_code)!} compact/>}
                    <div className="w-10 h-10 shrink-0 rounded-2xl bg-gray-100 flex items-center justify-center text-gray-600">
                      {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                    </div>
                  </div>
                </div>

                {/* Expanded Activities List */}
                {isExpanded && (
                  <div className="p-6 pt-0 border-t border-gray-100 bg-gray-50/40">
                    {isLoadingActivities ? (
                      <div className="flex items-center justify-center py-8 gap-3 text-gray-400 text-sm">
                        <Loader2 className="animate-spin" size={20} />
                        Đang tải các hoạt động...
                      </div>
                    ) : detailErrors[lesson.lesson_code] ? (
                      <div role="alert" className="py-6 text-center space-y-2"><p className="text-sm text-red-700">{detailErrors[lesson.lesson_code]}</p><button className="min-h-11 rounded-xl border border-red-300 bg-white px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-50 transition-colors" onClick={()=>fetchLessonDetail(lesson.lesson_code)}>Thử lại</button></div>
                    ) : activities.length === 0 ? (
                      <p className="text-sm text-gray-400 py-4 text-center">
                        Bài học chưa có hoạt động nào.
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-4">
                        {activities.map((act) => {
                          const typeCfg = GAME_TYPE_LABELS[act.game_type] || {
                            label: act.game_type,
                            icon: Gamepad2,
                            color: "bg-gray-50 text-gray-700 border-gray-200",
                          };
                          const TypeIcon = typeCfg.icon;
                          const activityIcon = getCurriculumActivityIcon(act.activity_code, act.game_type, act.title);

                          const progress=overview.data?.activities.find(a=>a.activityId===act.activity_id)?.progress;
                          const isClassAssigned=Boolean(progress&&(progress.isResubmission||progress.status==='needs_revision'||overview.data?.practices.some(p=>p.activity_id===act.activity_id&&p.progress?.attemptId===progress.attemptId)));
                          const canPlay=act.readiness==='ready'||Boolean(act.can_preview);
                          const canOpen=Boolean(isClassAssigned&&progress?.href)||canPlay;
                          const targetHref=isClassAssigned&&progress?.href
                            ? progress.href
                            : canPlay
                              ? `/curriculum/${encodeURIComponent(lesson.lesson_code)}/${encodeURIComponent(act.activity_code)}`
                              : '#';
                          const displayTitle=act.title.replace(/^(\d+)\.\s*/, '$1. ').replace(/\s{2,}/g, ' ').trim();
                          return (
                            <Link
                              key={act.activity_code}
                              href={targetHref}
                              aria-disabled={!canOpen}
                              onClick={event=>{if(!canOpen)event.preventDefault();}}
                              className={`group p-5 rounded-2xl border transition-all flex flex-col justify-between gap-4 focus-visible:outline-2 focus-visible:outline-primary-600 ${
                                canOpen
                                  ? "bg-white border-gray-200/70 hover:border-primary-500 hover:shadow-lg"
                                  : "bg-gray-50 border-gray-200 opacity-65 cursor-not-allowed"
                              }`}
                            >
                              <div className="space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-xl border ${typeCfg.color}`}
                                  >
                                    <span>{typeCfg.label}</span>
                                  </span>
                                  <span className="text-[11px] font-bold text-gray-400 shrink-0">
                                    {act.activity_code}
                                  </span>
                                </div>

                                <div className="flex items-center gap-3.5">
                                  {activityIcon ? (
                                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full bg-white shadow-xs transition-transform group-hover:scale-105">
                                      <Image
                                        unoptimized
                                        width={56}
                                        height={56}
                                        src={activityIcon}
                                        alt=""
                                        aria-hidden="true"
                                        className="h-full w-full object-contain mix-blend-multiply"
                                      />
                                    </div>
                                  ) : (
                                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-[2.5px] border-purple-500 bg-white text-purple-700 shadow-xs transition-transform group-hover:scale-105">
                                      <TypeIcon size={24} aria-hidden="true" />
                                    </div>
                                  )}
                                  <h4 className={`min-w-0 flex-1 font-bold text-gray-900 leading-snug line-clamp-3 ${canOpen ? "group-hover:text-primary-600 transition-colors" : ""}`}>
                                    {displayTitle}
                                  </h4>
                                </div>
                              </div>

                              {progress&&<LearningState value={progress}/>}
                              <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                                <span className={`text-xs font-semibold ${act.is_completed ? 'text-emerald-700' : act.readiness==='ready' ? 'text-emerald-600' : 'text-amber-700'}`}>
                                  {act.is_completed?'Đã đạt':act.readiness==='ready'?'Sẵn sàng':'Đang biên soạn'}
                                </span>
                                <span className={`inline-flex items-center gap-1 text-sm font-bold ${canOpen ? "text-primary-600 group-hover:translate-x-1 transition-transform" : "text-gray-400"}`}>
                                  {!canOpen?'Chưa mở':progress?'Mở lượt đã lưu':act.readiness==='ready'?'Vào học':'Xem thử'} {canOpen && <Play size={14} className="fill-current" />}
                                </span>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {overview.data&&!overview.error&&<GroupLearningList groups={overview.data.groups}/>}
    </div>
  );
}
