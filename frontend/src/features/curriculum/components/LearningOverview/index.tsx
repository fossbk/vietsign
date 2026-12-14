"use client";
import {useEffect,useState} from 'react';import Link from 'next/link';import Model,{LearningOverview,LearningProgress,LearningCounts,LearningStatus} from '@/domain/entities/CurriculumLearning';import {errorMessage} from '../AttemptGame/useCurriculumAttempt';import {button,primaryButton,subtleButton} from '../AttemptGame/GameViews';
import CurriculumModel from '@/domain/entities/Curriculum';import {draftAttemptIds,hasLocalRecordingDraft} from '../AttemptGame/recordingDrafts';
export const learningLabels:Record<LearningStatus,string>={not_started:'Chưa làm',in_progress:'Đang làm',ready_to_submit:'Chờ lưu kết quả',viewed:'Đã xem',submitted:'Đã nộp',pending_review:'Chờ nhận xét',needs_revision:'Cần làm lại',reviewed:'Đã nhận xét',completed:'Đã hoàn thành',practiced:'Đã hoàn thành'};
function readUserId(){try{const u=JSON.parse(localStorage.getItem('user')||'null');return u?.user_id||u?.id||null;}catch{return null;}}
async function localDrafts(){const ids=await draftAttemptIds().catch(()=>[]);if(!ids.length)return [];const userId=readUserId();if(!userId)return [];const found=await Promise.all(ids.map(async id=>{try{const a=await CurriculumModel.getAttempt(id);return a.status==='open'&&await hasLocalRecordingDraft(a)?{attemptId:id,title:a.config.title||'Lượt thực hành'}:null;}catch{return null;}}));if(String(readUserId())!==String(userId))return [];return found.filter((a):a is {attemptId:string;title:string}=>!!a);}
export function useLearningOverview(){const [data,setData]=useState<LearningOverview|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[revision,setRevision]=useState(0);useEffect(()=>{let active=true;void Model.overview().then(async r=>{r.localDrafts=await localDrafts();if(active){setData(r);setError('');}}).catch(e=>{if(active)setError(errorMessage(e));}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[revision]);return {data,error,loading,reload:()=>{setLoading(true);setRevision(n=>n+1);}};}
export function LearningCount({value,compact=false}:{value:LearningCounts;compact?:boolean}){
 const percent=value.total?Math.min(100,Math.round((value.attempted/value.total)*100)):0;
 const doneCount=(value.officialCompleted||0)+(value.statuses.practiced||0)+(value.statuses.viewed||0)+(value.statuses.reviewed||0);
 const inProgressCount=(value.statuses.in_progress||0)+(value.statuses.ready_to_submit||0);
 const needsRevisionCount=value.statuses.needs_revision||0;
 if(compact){return <div className="flex flex-wrap items-center justify-end gap-1.5 text-xs"><span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 font-semibold text-gray-700 whitespace-nowrap">Đã học {value.attempted}/{value.total}</span></div>;}
 return <div className="space-y-2.5 text-sm">
  <div className="flex flex-wrap items-center gap-2">
   <span className="inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-3 py-1 font-medium text-gray-800">Đã học {value.attempted}/{value.total} hoạt động</span>
   {doneCount>0&&<span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-semibold text-emerald-800">Đã hoàn thành: {doneCount}</span>}
   {inProgressCount>0&&<span className="inline-flex items-center rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-xs font-semibold text-primary-800">Đang làm: {inProgressCount}</span>}
   {needsRevisionCount>0&&<span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Cần làm lại: {needsRevisionCount}</span>}
  </div>
  {value.total>0&&<div className="h-2 w-full overflow-hidden rounded-full bg-gray-100" aria-hidden="true"><div className="h-full rounded-full bg-primary-600 transition-all" style={{width:`${percent}%`}}/></div>}
 </div>;
}
export function LearningState({value,hideStatus=false}:{value:LearningProgress;hideStatus?:boolean}){
 return <div className="space-y-1 text-sm text-gray-700" aria-label="Tiến độ lượt làm bài">
  {!hideStatus&&<p className="font-bold text-gray-900">{learningLabels[value.status]}{value.isResubmission?' · Lần nộp lại':''}</p>}
  <p className="text-xs text-gray-600">{value.done}/{value.required} mục {value.isResubmission?'cần làm lại':'đã làm'}{value.viewed?` · Đã xem ${value.viewed} mục`:''}{value.submitted?` · Đã nộp ${value.submitted} clip`:''}</p>
  {value.nextTaskLabel&&value.status==='in_progress'&&<p className="text-xs text-gray-500">Tiếp theo: {value.nextTaskLabel}</p>}
 </div>;
}
export function LearningOverviewPanel({data,error,loading,reload}:ReturnType<typeof useLearningOverview>){
 return <section aria-label="Học tiếp và tiến độ" className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
  <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold text-gray-900">Học tiếp và tiến độ</h2><button type="button" className={subtleButton} disabled={loading} onClick={reload}>Cập nhật tiến độ</button></div>
  {loading&&<p role="status" className="text-sm text-gray-500">Đang cập nhật tiến độ…</p>}
  {error?<div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50/40 p-4 text-red-800"><p>{error}</p><button type="button" className={button} onClick={reload}>Thử tải lại tiến độ</button></div>:data&&<>
   <LearningCount value={data.summary}/>
   {data.localDrafts?.length?<section aria-label="Video nháp trên thiết bị" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4"><h3 className="font-bold text-amber-950">Video nháp chưa nộp trên thiết bị này</h3>{data.localDrafts.map(d=><Link key={d.attemptId} href={`/curriculum/attempts/${d.attemptId}`} className="block min-h-11 py-2 font-semibold text-amber-900 underline">Mở video nháp: {d.title}</Link>)}</section>:null}
   {data.resume?<article className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4"><h3 className="font-bold text-emerald-950">{data.resume.scope==='class'?'Ưu tiên thực hành trong lớp':'Tiếp tục lượt đang làm'}</h3><p className="font-semibold text-gray-900">{data.resume.title}{data.resume.className?` · ${data.resume.className}`:''}</p><LearningState value={data.resume}/><Link data-testid="learning-resume" className={`${primaryButton} inline-flex items-center justify-center`} href={data.resume.href}>{data.resume.status==='needs_revision'?'Xem yêu cầu làm lại':'Học tiếp'}</Link></article>:<p className="text-sm text-gray-500">Chọn một bài học bên dưới để bắt đầu.</p>}
  </>}
 </section>;
}
