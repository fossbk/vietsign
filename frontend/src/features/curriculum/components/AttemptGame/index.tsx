"use client";
import React,{useEffect,useRef,useState} from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {CurriculumActivity,CurriculumAttempt} from '@/domain/entities/Curriculum';
import {useCurriculumAttempt,taskDone} from './useCurriculumAttempt';
import {BucketBoard,button,FlipCards,MatchingBoard,MemoryBoard,primaryButton,QuizTask,SequenceTask,subtleButton,TaskSteps} from './GameViews';
import {LearningItemRenderer} from './LearningItemRenderer';
import {Recorder} from './Recorder';
import {CompoundLearning} from './CompoundLearning';
import {RecordingBoard} from './RecordingBoard';
import {FeedbackPanel} from './FeedbackPanel';
export interface AttemptGameProps {activityCode:string;activity?:CurriculumActivity;classPracticeId?:string;initialAttemptId?:string;onComplete?:()=>void;nextHref?:string;nextLabel?:string;backHref?:string;backLabel?:string}
type Runtime=ReturnType<typeof useCurriculumAttempt>;

const ROUND_TITLE_MAP:Record<string,string>={
 symbols:'Ký hiệu',
 words:'Từ vựng',
 letters:'Chữ cái',
 numbers:'Chữ số',
 quantities:'Số lượng',
 phrases:'Từ ghép',
 'atomic-phrases':'Từ ghép',
 'source-questions':'Câu hỏi',
 'source-distractors':'Chọn thẻ chữ',
 'source-distractors-extra':'Chọn thẻ chữ (mở rộng)',
 'confusable-pairs':'Cặp dễ nhầm',
 'count-objects':'Đếm đồ vật',
 'number-hand':'Số và ký hiệu',
 'word-meaning':'Từ và hình ảnh',
 'tone-baskets':'Phân loại dấu thanh',
 'five-pairs':'Tìm cặp',
 'six-pairs':'Tìm cặp',
 'three-sequences':'Điền dãy số',
 ascending:'Xếp tăng dần',
 descending:'Xếp giảm dần',
 advanced:'Nâng cao',
 ca:'Nhóm ca / cà / cá',
 be:'Nhóm bè / bé / bế / bê',
 o:'Nhóm vần o',
 oo:'Nhóm vần ô',
};

function formatRoundButtonLabel(title:string,index:number){
 const clean=title.trim();
 const prefix=`Lượt ${index+1}`;
 if(!clean||clean===prefix)return prefix;
 const partMatch=clean.match(/^([a-z0-9-]+)(?:\s*·\s*(.+))$/);
 if(partMatch&&ROUND_TITLE_MAP[partMatch[1]]){
  return `${prefix} · ${ROUND_TITLE_MAP[partMatch[1]]} · ${partMatch[2]}`;
 }
 if(ROUND_TITLE_MAP[clean])return `${prefix} · ${ROUND_TITLE_MAP[clean]}`;
 return `${prefix} · ${clean}`;
}

function formatActivityTitle(title:string){
 return title.replace(/^(\d+)\.\s*/, '$1. ').replace(/\s{2,}/g, ' ').trim();
}

export function AttemptGame(props:AttemptGameProps){
 const runtime=useCurriculumAttempt(props);
 if(!runtime.attempt)return <div className="space-y-4 p-8 text-center" role="status">{runtime.busy?'Đang tải phiên làm bài…':<><p role="alert">{runtime.error}</p><button type="button" className={button} onClick={()=>void runtime.reload()}>Thử lại</button></>}</div>;
 return <AttemptSession key={runtime.attempt.attemptId} runtime={runtime} attempt={runtime.attempt} nextHref={props.nextHref} nextLabel={props.nextLabel} backHref={props.backHref} backLabel={props.backLabel}/>;
}
function AttemptSession({runtime,attempt,nextHref,nextLabel,backHref,backLabel}:{runtime:Runtime;attempt:CurriculumAttempt;nextHref?:string;nextLabel?:string;backHref?:string;backLabel?:string}){
 const sectionRef=useRef<HTMLElement>(null);
 const wasFinalized=useRef(Boolean(attempt.result));
 useEffect(()=>{
  const isFinalized=Boolean(attempt.result);
  if(isFinalized&&!wasFinalized.current){
   sectionRef.current?.scrollIntoView({behavior:'smooth',block:'start'});
  }
  wasFinalized.current=isFinalized;
 },[attempt.result]);
 const rounds=attempt.config.rounds||[{id:'legacy',title:'Lượt 1',available:true,complete:attempt.config.tasks.every(t=>taskDone(attempt,t)),solved:false}];
 const [roundId,setRoundId]=useState(()=>rounds.find(r=>r.available&&!r.complete)?.id||rounds[0].id);
 const round=rounds.find(r=>r.id===roundId)||rounds[0];const index=rounds.indexOf(round);const tasks=attempt.config.tasks.filter(t=>(t.roundId||'legacy')===round.id);
 const answered=attempt.config.tasks.filter(t=>taskDone(attempt,t)).length;
 const allDone=answered===attempt.config.tasks.length;const {busy,send}=runtime;
 const props={attempt,tasks,busy,send};const game=attempt.config.game_type;
 const roundTaskIds=new Set(tasks.map(t=>t.id));
 const lastRoundAnswer=attempt.answers.filter(a=>roundTaskIds.has(a.taskId)).at(-1);
 const hasInlineFeedback=['ChoiceQuizGame','SequenceOrderGame','BucketDropGame','MemoryCardGame'].includes(game);
 const firstKind=tasks[0]?.kind;
 let view:React.ReactNode;
 if(game==='VideoPracticeRecorder'&&attempt.recording)view=<RecordingBoard {...props} busy={busy||runtime.pendingOperation} fixture={false}/>;
 else if(game==='FlipCardViewer')view=<FlipCards {...props}/>;
 else if(game==='LineMatchingGame'||game==='JigsawPuzzleGame'||(game==='MemoryCardGame'&&firstKind==='pair'))view=<MatchingBoard {...props}/>;
 else if(game==='BucketDropGame')view=<BucketBoard {...props}/>;
 else if(game==='MemoryCardGame'&&firstKind==='memory'&&tasks[0])view=<MemoryBoard attempt={attempt} task={tasks[0]} busy={busy} send={send}/>;
 else view=<TaskSteps {...props}>{task=>task.kind==='sequence'?<SequenceTask key={task.id} attempt={attempt} task={task} busy={busy} send={send}/>:task.kind==='recording'?<div className="space-y-4"><LearningItemRenderer value={task.prompt}/>{task.sample&&<LearningItemRenderer value={task.sample}/>}<Recorder key={`${attempt.attemptId}:${task.id}`} attemptId={attempt.attemptId} task={task} disabled={busy||taskDone(attempt,task)} onUpload={async uploadId=>{await send(task,{uploadId});}}/></div>:<QuizTask key={task.id} attempt={attempt} task={task} busy={busy} send={send}/>}</TaskSteps>;
 return <section ref={sectionRef} className="mx-auto max-w-5xl scroll-mt-20 space-y-5 text-gray-900" aria-label="Hoạt động ký hiệu">
  <header className="space-y-3 text-center">{attempt.config.icon&&<Image unoptimized width={72} height={72} src={attempt.config.icon} alt="Biểu tượng hoạt động" className="mx-auto h-16 w-16 object-contain"/>}<h2 className="text-2xl font-black">{formatActivityTitle(runtime.title)}</h2></header>
  {attempt.isPreview&&<p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Xem thử nội dung đang biên soạn. Kết quả thử được lưu riêng.</p>}
  {attempt.isPreview&&attempt.config.previewNavigation&&<><p role="note" className="rounded-xl bg-blue-50 p-3 text-sm">Chế độ xem nháp: giáo viên có thể đổi lượt để kiểm tra học liệu. Đây không phải điều kiện mở khóa dành cho học sinh.</p>{!!attempt.config.draftNotices?.length&&<details className="rounded-xl border border-amber-200 bg-amber-50 p-4"><summary className="min-h-11 cursor-pointer font-bold">Nội dung cần duyệt{attempt.config.sourcePackage?.phase?` · ${attempt.config.sourcePackage.phase}`:''}</summary><ul className="mt-2 list-disc space-y-2 pl-5">{attempt.config.draftNotices.map((notice,i)=><li key={i}>{notice}</li>)}</ul></details>}</>}
  {attempt.config.compound&&<CompoundLearning content={attempt.config.compound} taskIds={attempt.config.tasks.map(t=>t.id)}/>}
  {runtime.updateAvailable&&<div role="status" className="rounded-xl border border-blue-300 bg-blue-50 p-4"><p className="font-medium text-blue-900">Đã có nội dung nháp mới. Lượt đang mở vẫn giữ phiên bản cũ.</p><button type="button" className={`${primaryButton} mt-2`} disabled={busy} onClick={()=>void runtime.restart()}>Bắt đầu lượt với nội dung mới</button></div>}
  <FeedbackPanel attempt={attempt} reload={()=>runtime.reload()}/>
  {runtime.error&&<div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-800"><p>{runtime.error}</p><button type="button" className={`${button} mt-2`} disabled={busy} onClick={()=>void runtime.retry()}>Thử lại thao tác</button></div>}
  {busy&&<p role="status" className="text-sm">Đang lưu thao tác…</p>}
  {attempt.result?<div className="space-y-5 rounded-2xl border bg-white p-7 text-center shadow-sm">
   <h3 className="text-2xl font-bold">{attempt.review?.status==='reviewed'?'Đã nhận xét đủ các mục':attempt.review?.status==='needs_revision'?'Có mục cần làm lại':attempt.review?.status==='resubmitted'?'Đã có lần nộp lại':attempt.result.reviewStatus==='pending_review'?'Đã nộp, đang chờ nhận xét':attempt.result.reviewStatus==='viewed_all'?'Đã xem đủ các thẻ':attempt.result.isCompleted?'Đã đạt yêu cầu':'Đã lưu lượt làm bài'}</h3>
   {attempt.result.reviewStatus==='assessed'&&<p className="text-xl font-semibold text-gray-800">Điểm: {attempt.result.score}</p>}
   {attempt.result.firstCorrect!==undefined&&game==='ChoiceQuizGame'&&<p>Đúng ngay lần đầu: {attempt.result.firstCorrect}/{attempt.result.required} mục. Kết quả sau thử lại được lưu riêng.</p>}
   {game==='MemoryCardGame'&&attempt.result.moves!==undefined&&<p>Số lượt lật: {attempt.result.moves}</p>}
   {attempt.result.stars>0&&<p aria-label={`${attempt.result.stars} sao`} className="text-3xl">{'⭐'.repeat(attempt.result.stars)}</p>}
   {attempt.recording&&<RecordingBoard attempt={attempt} tasks={attempt.config.tasks} busy={busy} send={send} fixture={false}/>}
   <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
    {runtime.canRestart&&<button type="button" className={nextHref?button:primaryButton} disabled={busy} onClick={()=>void runtime.restart()}>Chơi lượt mới</button>}
    {nextHref&&<Link href={nextHref} className={`${primaryButton} inline-flex items-center justify-center`}>{nextLabel||'Hoạt động tiếp theo'} →</Link>}
    <Link href={backHref||(attempt.review?.practiceId?`/curriculum/class-practice/${attempt.review.practiceId}`:'/curriculum')} className={`${subtleButton} inline-flex items-center justify-center`}>{backLabel||(attempt.review?.practiceId?'Về thực hành lớp':'Về chương trình ký hiệu')}</Link>
   </div>
  </div>:<>
   <div className="space-y-2"><p className="font-bold text-gray-800" aria-label="Tiến độ hoạt động">Đã làm {answered}/{attempt.config.tasks.length} mục · Lượt {index+1}/{rounds.length}</p><progress aria-label="Tiến độ các mục" value={answered} max={attempt.config.tasks.length} className="h-3 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-gray-100 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary-600"/></div>
   <nav aria-label="Các lượt chơi" className="flex flex-wrap gap-2">{rounds.map((r,i)=><button type="button" key={r.id} className={r.id===round.id?primaryButton:r.available?button:subtleButton} disabled={busy||!r.available} aria-current={r.id===round.id?'step':undefined} onClick={()=>setRoundId(r.id)}>{r.complete?'✓ ':!r.available?'🔒 ':''}{formatRoundButtonLabel(r.title,i)}</button>)}</nav>
   <div key={`${attempt.attemptId}:${round.id}`} className="overflow-hidden rounded-2xl border bg-white p-3 sm:p-5 shadow-sm">{view}</div>
   {!hasInlineFeedback&&lastRoundAnswer?.correct===true&&<p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 font-bold text-emerald-700">✓ {lastRoundAnswer.eventKind==='view'?'Đã ghi nhận xem thẻ. Đây là tiến độ xem, chưa phải đánh giá kỹ năng.':'Đúng rồi!'}</p>}
   {!hasInlineFeedback&&lastRoundAnswer?.correct===false&&<p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 font-bold text-amber-800">{lastRoundAnswer.exhausted?'Đã hết lượt thử cho mục này.':'Chưa đúng, hãy thử lại.'}</p>}
   <div className="flex flex-wrap justify-between gap-3">
    {runtime.canRestart&&<button type="button" className={subtleButton} disabled={busy} onClick={()=>void runtime.restart()}>Bắt đầu lượt làm mới</button>}
    {index<rounds.length-1&&<button type="button" className={(round.complete||attempt.config.previewNavigation)&&rounds[index+1].available?primaryButton:button} disabled={busy||!rounds[index+1].available||(!attempt.config.previewNavigation&&!round.complete)} onClick={()=>setRoundId(rounds[index+1].id)}>Sang lượt tiếp theo →</button>}
   </div>
   <button type="button" className={`${allDone?primaryButton:button} w-full`} disabled={busy||!allDone} onClick={()=>void runtime.submit()}>Lưu kết quả hoạt động</button>
  </>}
 </section>;
}
