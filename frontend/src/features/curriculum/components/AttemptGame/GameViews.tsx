"use client";
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import Image from 'next/image';
import {Inbox} from 'lucide-react';
import {AttemptEvent,AttemptFeedback,AttemptTask,CurriculumAttempt,TaskPresentation} from '@/domain/entities/Curriculum';
import {CountingPrompt,LearningItemRenderer} from './LearningItemRenderer';
import {taskDone} from './useCurriculumAttempt';

export type Answer=AttemptFeedback&{eventId:string;taskId:string};
export type Send=(task:AttemptTask,input:Omit<AttemptEvent,'eventId'|'taskId'>)=>Promise<AttemptFeedback|undefined>;
export interface GameProps {attempt:CurriculumAttempt;tasks:AttemptTask[];busy:boolean;send:Send}
export const button='min-h-12 rounded-xl border-2 border-primary-300 bg-white px-4 py-3 font-bold transition-colors hover:bg-primary-50 focus-visible:outline-4 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';
export const primaryButton='min-h-12 rounded-xl border-2 border-primary-600 bg-primary-600 px-4 py-3 font-bold text-white transition-colors hover:bg-primary-700 hover:border-primary-700 focus-visible:outline-4 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';
export const subtleButton='min-h-12 rounded-xl border-2 border-gray-300 bg-white px-4 py-3 font-semibold text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-4 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';
const latest=(a:CurriculumAttempt,id:string)=>a.answers.filter(r=>r.taskId===id).at(-1);
function hasMissingMedia(p?:TaskPresentation):boolean{
 if(!p)return false;
 if(p.missing)return true;
 return Boolean(p.parts?.some(hasMissingMedia)||p.objects?.some(o=>hasMissingMedia(o.presentation))||p.angles?.some(hasMissingMedia)||hasMissingMedia(p.background)||hasMissingMedia(p.highlightVideo));
}
function safeSaveDraft(key:string,value:string|null){
 try{if(value===null)sessionStorage.removeItem(key);else sessionStorage.setItem(key,value);}catch{/* ignore storage errors */}
}

/** Mouse drag, touch drag and keyboard tap-to-place share one target action. */
export function TransferButton({label,disabled,onSelect,onDrop,onDragBegin,dragValue,children}:{label:string;disabled:boolean;onSelect:()=>void;onDrop:(id:string)=>void;onDragBegin?:()=>void;dragValue?:string;children?:React.ReactNode}){
 const gesture=useRef<{x:number;y:number;dragged:boolean}|null>(null);
 return <button type="button" aria-label={label} disabled={disabled} draggable={!disabled} onDragStart={e=>{e.dataTransfer.setData('text/plain',label);if(dragValue)e.dataTransfer.setData('application/vietsign-transfer',dragValue);(onDragBegin||onSelect)();}} onPointerDown={e=>{if(e.pointerType==='touch'){gesture.current={x:e.clientX,y:e.clientY,dragged:false};e.currentTarget.setPointerCapture(e.pointerId);}}}
  onPointerMove={e=>{if(gesture.current&&Math.hypot(e.clientX-gesture.current.x,e.clientY-gesture.current.y)>8)gesture.current.dragged=true;}}
  onPointerCancel={()=>{gesture.current=null;}}
  onPointerUp={e=>{const g=gesture.current;if(g?.dragged){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-drop-id]');if(target?.dataset.dropId)onDrop(target.dataset.dropId);e.preventDefault();gesture.current=null;}}}
  onClick={()=>{if(!gesture.current?.dragged)onSelect();gesture.current=null;}}
  className={`${button} touch-none`}>{children||label}</button>;
}
export function FlipCards({attempt,tasks,busy,send}:GameProps){
 const [open,setOpen]=useState<Set<string>>(new Set());
 return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{tasks.map(t=>{
  const isOpen=open.has(t.id),viewed=taskDone(attempt,t);
  const labelText=(t.label||t.id).trim();
  const duplicateFrontText=!isOpen&&t.prompt.type==='text'&&(t.prompt.content||'').trim()===labelText;
  return <article key={t.id} className={`flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-2xl border-2 p-4 transition-colors ${viewed?'border-emerald-500 bg-emerald-50/30':'border-gray-200 bg-white'}`}>
   <h3 className="font-bold text-gray-900">{t.label||t.id}{viewed?' · ✓ Đã xem':''}</h3>
   <div className="flex min-w-0 flex-1 items-center justify-center">
    {isOpen?<LearningItemRenderer value={t.sample||t.prompt}/>:duplicateFrontText?<div className="flex min-h-32 w-full flex-col items-center justify-center rounded-xl bg-gray-50 p-4 text-center"><span className="text-4xl font-black text-gray-900">{t.prompt.content}</span><span className="mt-2 text-xs text-gray-500">Chạm để lật xem ký hiệu mẫu</span></div>:<LearningItemRenderer value={t.prompt}/>}
   </div>
   <button type="button" className={`${isOpen?subtleButton:primaryButton} w-full`} disabled={busy} onClick={()=>{
    const opening=!isOpen;setOpen(prev=>{const next=new Set(prev);if(opening)next.add(t.id);else next.delete(t.id);return next;});
    if(opening&&!viewed&&!t.sample?.missing)void send(t,{action:'view'});
   }}>{isOpen?'Úp thẻ':`Lật thẻ ${t.label||t.id}`}</button>
  </article>;
 })}</div>;
}
export function MatchingBoard({attempt,tasks,busy,send}:GameProps){
 const [selected,setSelected]=useState<string|null>(null);
 const [hintMsg,setHintMsg]=useState('');
 const box=useRef<HTMLDivElement>(null);const left=useRef<Record<string,HTMLElement|null>>({}),right=useRef<Record<string,HTMLElement|null>>({});
 const [lines,setLines]=useState<Array<{key:string;d:string}>>([]);const puzzle=attempt.config.game_type==='JigsawPuzzleGame';
 const options=tasks[0]?.options||[];
 const isMatched=(t:AttemptTask)=>attempt.answers.some(a=>a.taskId===t.id&&a.correct===true);
 const isExhausted=(t:AttemptTask)=>!isMatched(t)&&taskDone(attempt,t);
 const solved=tasks.filter(isMatched);
 const selectedTask=tasks.find(t=>t.id===selected);
 const matches=solved.map(t=>({task:t,answer:attempt.answers.filter(a=>a.taskId===t.id&&a.correct).at(-1)}));
 const used=new Set(matches.flatMap(m=>m.answer?.choiceIds||[]));
 const key=matches.map(m=>`${m.task.id}:${m.answer?.choiceIds?.[0]}`).join('|');
 const missingAny=tasks.some(t=>hasMissingMedia(t.prompt))||options.some(o=>hasMissingMedia(o.presentation));
 useLayoutEffect(()=>{
  const container=box.current;if(!container||puzzle)return;
  const update=()=>{const outer=container.getBoundingClientRect();setLines(tasks.flatMap(t=>{
   const answer=attempt.answers.filter(a=>a.taskId===t.id&&a.correct).at(-1);const target=answer?.choiceIds?.[0];if(!target)return [];
   const l=left.current[t.id]?.getBoundingClientRect(),r=right.current[target]?.getBoundingClientRect();if(!l||!r)return [];
   return [{key:t.id,d:`M ${l.right-outer.left} ${l.top+l.height/2-outer.top} C ${outer.width/2} ${l.top+l.height/2-outer.top}, ${outer.width/2} ${r.top+r.height/2-outer.top}, ${r.left-outer.left} ${r.top+r.height/2-outer.top}`}];
  }));};update();const observer=new ResizeObserver(update);observer.observe(container);return()=>observer.disconnect();
 // Position the verified links again when their target IDs or board size change.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key,puzzle]);
 const connect=async(t:AttemptTask,id:string)=>{setHintMsg('');const result=await send(t,{choiceIds:[id]});if(result)setSelected(null);};
 const matchedText=(t:AttemptTask)=>{
  const targetId=matches.find(m=>m.task.id===t.id)?.answer?.choiceIds?.[0];
  const opt=options.find(o=>o.id===targetId);
  if(opt?.presentation.type==='text'&&opt.presentation.content)return opt.presentation.content;
  if(opt?.presentation.label)return opt.presentation.label;
  if(t.prompt.type==='text'&&t.prompt.content)return t.prompt.content;
  if(t.label)return t.label;
  return '';
 };
 return <div className="space-y-4">
  <p className="text-sm text-gray-700">{puzzle?'Chọn hoặc kéo một mảnh hình sang mảnh từ tương ứng. Ghép sai, mảnh vẫn ở vị trí cũ.':'Chọn một thẻ bên trái rồi chọn thẻ tương ứng bên phải.'}</p>
  {missingAny&&<p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Một số ảnh/video học liệu trong lượt này đang được bổ sung.</p>}
  {selectedTask&&<p role="status" className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-2.5 text-sm font-semibold text-primary-900">Đang chọn vế trái — chạm nút “Ghép vào đây” ở cột bên phải để nối.</p>}
  {hintMsg&&!selectedTask&&<p role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-medium text-blue-900">{hintMsg}</p>}
  <div ref={box} className="relative grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-8 md:gap-x-14">
   {!puzzle&&<svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">{lines.map(l=><path key={l.key} d={l.d} fill="none" stroke="#059669" strokeWidth="3"/>)}</svg>}
   <div className="min-w-0 space-y-3">{tasks.map(t=>{
    const matched=isMatched(t),exhausted=isExhausted(t),done=taskDone(attempt,t),mergedLabel=matched?matchedText(t):'';
    return <article ref={el=>{left.current[t.id]=el;}} key={t.id} className={`relative flex min-w-0 flex-col justify-between gap-2 overflow-hidden border-2 p-3 transition-colors ${puzzle?'rounded-l-3xl border-dashed':'rounded-xl'} ${selected===t.id?'border-primary-600 bg-primary-50/40 ring-2 ring-primary-200':matched?'border-emerald-600 bg-emerald-50':exhausted?'border-amber-500 bg-amber-50':'border-gray-200 bg-white'}`}>
     {puzzle&&<span aria-hidden="true" className={`absolute -right-3 top-1/2 h-6 w-6 rounded-full border-2 border-dashed ${matched?'border-emerald-600 bg-emerald-50':'border-gray-300 bg-white'}`}/>}
     <LearningItemRenderer value={t.prompt} compact hideLabel/>
     {puzzle&&matched&&<p className="rounded-r-2xl bg-emerald-100 p-3 font-bold">✓ Hai mảnh đã ghép{mergedLabel?`: ${mergedLabel}`:''}</p>}
     {exhausted&&<p className="rounded-xl bg-amber-100 p-2 text-sm font-bold text-amber-900">✗ Đã hết lượt thử cho thẻ này</p>}
     <TransferButton label={`Chọn vế trái ${t.label||t.id}`} dragValue={t.id} disabled={busy||done} onDragBegin={()=>{setHintMsg('');}} onSelect={()=>{setHintMsg('');setSelected(prev=>prev===t.id?null:t.id);}} onDrop={id=>{void connect(t,id);}}>{matched?'✓ Đã ghép':exhausted?'Hết lượt thử':selected===t.id?'✓ Đang chọn (chạm để hủy)':'Chọn / kéo mảnh'}</TransferButton>
    </article>;
   })}</div>
   <div className="min-w-0 space-y-3">{options.map(o=><article ref={el=>{right.current[o.id]=el;}} key={o.id} data-drop-id={o.id} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const source=tasks.find(t=>t.id===e.dataTransfer.getData('application/vietsign-transfer'))||selectedTask;if(source&&!used.has(o.id)&&!taskDone(attempt,source))void connect(source,o.id);}} className={`flex min-w-0 flex-col justify-between gap-2 overflow-hidden border-2 p-3 transition-colors ${puzzle?'rounded-r-3xl border-dashed':'rounded-xl'} ${used.has(o.id)?'border-emerald-600 bg-emerald-50':selectedTask?'border-primary-200 bg-white hover:border-primary-500':'border-gray-200 bg-white'}`}>
    <LearningItemRenderer value={o.presentation} compact hideLabel/>
    <button type="button" className={`${selectedTask&&!used.has(o.id)?primaryButton:button} ${!selectedTask&&!used.has(o.id)?'opacity-75':''}`} disabled={busy||used.has(o.id)} aria-disabled={!selectedTask||busy||used.has(o.id)} onClick={()=>{if(selectedTask)void connect(selectedTask,o.id);else setHintMsg('Hãy chọn một thẻ ở cột bên trái trước.');}} aria-label={`Ghép với ${o.presentation.label||o.presentation.content||'thẻ phải'}`}>{used.has(o.id)?'✓ Hai mảnh đã ghép':'Ghép vào đây'}</button>
   </article>)}</div>
  </div>
  {solved.length>0&&<p role="status" className="font-semibold text-emerald-700">Đã ghép đúng {solved.length}/{tasks.length} cặp.</p>}
 </div>;
}
export function TaskSteps({attempt,tasks,busy,children}:GameProps&{children:(task:AttemptTask,index:number)=>React.ReactNode}){
 const [index,setIndex]=useState(()=>{const n=tasks.findIndex(t=>!taskDone(attempt,t));return n<0?0:n;});
 const safeIndex=Math.min(index,Math.max(0,tasks.length-1));
 const current=tasks[safeIndex];
 if(!current)return null;
 const currentDone=taskDone(attempt,current);
 return <div className="space-y-4">
  {tasks.length>1&&<div className="flex flex-wrap items-center justify-between gap-2">
   <p className="font-bold text-gray-800">Mục {safeIndex+1}/{tasks.length}</p>
   <div className="flex flex-wrap gap-1.5" aria-hidden="true">{tasks.map((t,i)=>{const done=taskDone(attempt,t);return <button type="button" key={t.id} tabIndex={-1} onClick={()=>setIndex(i)} className={`h-2.5 rounded-full transition-all ${i===safeIndex?'w-6 bg-primary-600':done?'w-2.5 bg-emerald-500':'w-2.5 bg-gray-200'}`}/>;})}</div>
  </div>}
  {children(current,safeIndex)}
  {tasks.length>1&&<div className="flex justify-between gap-3 pt-2 border-t border-gray-100"><button type="button" className={subtleButton} disabled={busy||safeIndex===0} onClick={()=>setIndex(i=>Math.max(0,i-1))}>← Mục trước</button>
  {safeIndex<tasks.length-1&&<button type="button" className={currentDone?primaryButton:button} disabled={busy||!currentDone} onClick={()=>setIndex(i=>Math.min(tasks.length-1,i+1))}>Mục tiếp theo →</button>}</div>}
 </div>;
}
export function QuizTask({attempt,task,busy,send}:Omit<GameProps,'tasks'>&{task:AttemptTask}){
 const [selected,setSelected]=useState<string|null>(null);const last=latest(attempt,task.id);const done=taskDone(attempt,task);const counted=[...new Set(attempt.answers.filter(a=>a.taskId===task.id).flatMap(a=>a.countedIds||[]))];
 const hint=last?.correct===false&&!done;const ready=!task.requireCount||counted.length===task.prompt.count;
 const optionCount=task.options?.length||0;
 const missingAny=hasMissingMedia(task.prompt)||Boolean(task.options?.some(o=>hasMissingMedia(o.presentation)));
 const gridCols=optionCount===2?'grid gap-4 sm:grid-cols-2':'grid gap-4 sm:grid-cols-2 lg:grid-cols-3';
 const submitChoice=async()=>{
  if(!selected)return;
  const result=await send(task,{choiceIds:[selected]});
  if(result&&result.correct===false&&!result.terminal)setSelected(null);
 };
 return <div className="space-y-5">
  {missingAny&&<p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Một số ảnh/video học liệu trong câu hỏi này đang được bổ sung.</p>}
  {task.prompt.type==='counting'&&!task.prompt.missing?<CountingPrompt value={task.prompt} countedIds={counted} onCount={id=>{void send(task,{action:'count',objectId:id});}} disabled={busy||done}/>:<LearningItemRenderer value={task.prompt} hint={hint} replayToken={hint?(last?.tries||0):0} hideLabel/>}
  <fieldset disabled={busy||done||!ready} className={gridCols}><legend className="mb-3 font-semibold text-gray-800">{ready?'Chọn đáp án phù hợp':'Đếm đủ các vật trước khi chọn đáp án'}</legend>
   {task.options?.map(o=>{
    const isCorrect=Boolean(last?.correctOptionIds?.includes(o.id));
    const isWrongChosen=done&&last?.correct===false&&Boolean(last?.choiceIds?.includes(o.id));
    const isSelected=selected===o.id;
    return <article key={o.id} className={`flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-2xl border-2 p-3 transition-colors ${isCorrect?'border-emerald-600 bg-emerald-50/40':isWrongChosen?'border-amber-500 bg-amber-50/40':isSelected?'border-primary-600 bg-primary-50/30 ring-2 ring-primary-100':'border-gray-200 bg-white'}`}>
     <LearningItemRenderer value={o.presentation} hint={hint&&last?.choiceIds?.includes(o.id)} replayToken={hint&&last?.choiceIds?.includes(o.id)?last.tries||0:0} hideLabel/>
     <button type="button" aria-pressed={isSelected} aria-label={`Chọn đáp án ${o.presentation.label||o.presentation.content||o.id}`} className={`${isSelected?primaryButton:button} w-full`} onClick={()=>setSelected(o.id)}>{isCorrect?'✓ Đáp án đúng':isWrongChosen?'✗ Chưa đúng':isSelected?'✓ Đã chọn':'Chọn thẻ này'}</button>
    </article>;
   })}
  </fieldset>
  {!done&&<button type="button" className={`${primaryButton} w-full`} disabled={busy||!selected||!ready} onClick={()=>{void submitChoice();}}>Kiểm tra đáp án</button>}
  {last?.correct===true&&<p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 font-bold text-emerald-700">✓ Đúng rồi!</p>}
  {last?.correct===false&&!last.exhausted&&<p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 font-bold text-amber-800">Chưa đúng, hãy thử lại.</p>}
  {last?.remainingTries!==undefined&&last.remainingTries!==null&&!done&&<p className="text-sm font-semibold text-amber-800">Còn {last.remainingTries} lần chọn.</p>}
  {last?.exhausted&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">Đã hết lượt chọn. Hãy xem đáp án được đánh dấu rồi tiếp tục.</p>}
 </div>;
}
export function SequenceTask({attempt,task,busy,send}:Omit<GameProps,'tasks'>&{task:AttemptTask}){
 const answers=attempt.answers.filter(a=>a.taskId===task.id);const last=answers.at(-1);
 const locked={...task.fixedOptions,...(task.keepCorrect?Object.assign({},...answers.map(a=>a.lockedOptions||{})):{})} as Record<number,string>;
 const draftKey=`curriculum:g2:draft:${attempt.attemptId}:${task.id}`;
 const [slots,setSlots]=useState<Array<string|null>>(()=>{
  let draft:Array<string|null>=[];try{const value=JSON.parse(sessionStorage.getItem(draftKey)||'[]');if(Array.isArray(value)&&value.length===task.options?.length&&value.every(id=>id===null||task.options?.some(o=>o.id===id))&&new Set(value.filter(Boolean)).size===value.filter(Boolean).length)draft=value;}catch{}
  return task.options?.map((_,i)=>locked[i]||draft[i]||last?.choiceIds?.[i]||null)||[];
 });const [targetSlot,setTargetSlot]=useState<number|null>(null);
 const done=taskDone(attempt,task);
 const place=(id:string,index?:number)=>{
  if(busy||done)return;
  setSlots(prev=>{
   const next=prev.map((old,i)=>locked[i]||old);
   const target=index??(targetSlot!==null&&!locked[targetSlot]&&next[targetSlot]===null?targetSlot:next.findIndex(v=>v===null));
   if(target<0||locked[target]||next.includes(id))return next;
   next[target]=id;
   return next;
  });
  setTargetSlot(null);
 };
 const options=task.options||[];
 const missingAny=hasMissingMedia(task.prompt)||options.some(o=>hasMissingMedia(o.presentation));
 useEffect(()=>{safeSaveDraft(draftKey,done?null:JSON.stringify(slots));},[draftKey,done,slots]);
 const slotGridClass=slots.length<=5?'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5':'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5';
 return <div className="space-y-5">
  <LearningItemRenderer value={task.prompt} hideLabel/>
  <p className="text-sm text-gray-700">Chọn thẻ để xếp vào ô trống tiếp theo, chạm một ô trống trước để đặt vào đúng vị trí, hoặc kéo thẻ thả vào ô. Các ô có khóa sẽ được giữ lại.</p>
  {missingAny&&<p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Một số ảnh/video học liệu trong dãy này đang được bổ sung.</p>}
  <div className={slotGridClass}>{slots.map((id,index)=>{
   const option=id?options.find(o=>o.id===id):null;
   const isLocked=Boolean(locked[index]);
   const isTargeted=targetSlot===index&&!id&&!isLocked;
   return <div key={index} data-drop-id={String(index)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const dragged=e.dataTransfer.getData('application/vietsign-transfer')||e.dataTransfer.getData('application/vietsign-option');if(dragged)place(dragged,index);}} className={`flex min-w-0 flex-col justify-between space-y-2 overflow-hidden rounded-xl border-2 border-dashed p-3 ${isLocked?'border-emerald-600 bg-emerald-50':isTargeted?'border-primary-600 bg-primary-50/40 ring-2 ring-primary-200':'border-gray-300 bg-gray-50/40'}`}>
    {task.staircase&&<span className="text-xs font-bold uppercase tracking-wide text-primary-700">Bậc {index+1}</span>}
    <div className="min-w-0 flex-1">{option?<LearningItemRenderer value={option.presentation} compact hideLabel/>:<p className="py-6 text-center text-xs text-gray-400">Ô trống</p>}</div>
    <button type="button" aria-label={`Ô ${index+1}${isLocked?' cố định':''}`} disabled={busy||done||isLocked} onClick={()=>{if(id){setSlots(v=>v.map((value,i)=>i===index?null:value));setTargetSlot(null);}else setTargetSlot(prev=>prev===index?null:index);}} className={`${button} w-full text-sm`}>{isLocked?'🔒 ':''}Ô {index+1}{id&&!isLocked?' · Lấy thẻ ra':isTargeted?' · Đang chọn':''}</button>
   </div>;
  })}</div>
  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{options.filter(o=>!slots.includes(o.id)).map(o=><article key={o.id} className="flex min-w-0 flex-col justify-between space-y-2 overflow-hidden rounded-xl border border-gray-200 bg-white p-3">
   <LearningItemRenderer value={o.presentation} compact hideLabel/>
   <TransferButton label={`Chọn thẻ ${o.presentation.label||o.presentation.content}`} dragValue={o.id} disabled={busy||done} onDragBegin={()=>{}} onSelect={()=>place(o.id)} onDrop={slot=>place(o.id,Number(slot))}>{o.presentation.type==='text'?`Chọn thẻ ${o.presentation.content}`:'Chọn thẻ này'}</TransferButton>
  </article>)}</div>
  {!done&&<button type="button" className={`${primaryButton} w-full`} disabled={busy||slots.includes(null)} onClick={()=>{void send(task,{choiceIds:slots as string[]});}}>Kiểm tra thứ tự</button>}
  {last?.correct===true&&<p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 font-bold text-emerald-700">✓ Đúng rồi!</p>}
  {last?.correct===false&&<p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 font-bold text-amber-800">{last.exhausted?'Đã hết lượt thử cho mục này.':task.keepCorrect?'Chưa đúng. Các ô đúng đã được khóa — chạm ô sai để lấy thẻ ra rồi xếp lại.':'Chưa đúng, hãy thử lại.'}</p>}
 </div>;
}
export function BucketBoard({attempt,tasks,busy,send}:GameProps){
 const [guide,setGuide]=useState(false);
 const bucketsRef=useRef<HTMLDivElement>(null);
 const blocked=tasks.filter(t=>t.blockedReason);const pending=<>{blocked.map(t=><p key={t.id} role="status" className="rounded-xl border border-amber-400 bg-amber-50 p-4"><strong>{t.label||t.id}</strong>: {t.blockedReason}</p>)}</>;
 const playable=tasks.filter(t=>!t.blockedReason);
 const remaining=playable.filter(t=>!taskDone(attempt,t)).length;
 const completedCount=playable.length-remaining;
 const task=playable.find(t=>!taskDone(attempt,t));
 if(!task)return <div className="space-y-3"><p className="rounded-xl bg-emerald-50 p-5 font-bold">{blocked.length?'Đã xử lý các mục có giỏ; còn mục chờ biên tập.':'✓ Đã phân loại đủ các thẻ trong lượt.'}</p>{pending}</div>;
 const choose=(id:string)=>{setGuide(false);void send(task,{choiceIds:[id]});};const last=latest(attempt,task.id);
 const dragLabel=task.label?`Kéo thẻ ${task.label}`:'Kéo thẻ vào giỏ';
 const missingAny=hasMissingMedia(task.prompt)||hasMissingMedia(task.sample);
 return <div className="space-y-5">
  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-700">Chạm vào giỏ hoặc kéo thẻ vào giỏ tương ứng.</p><span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-700">Thẻ {completedCount+1}/{playable.length} · Còn {remaining}</span></div>
  {missingAny&&<p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Học liệu ảnh/video của thẻ này đang được bổ sung.</p>}
  <article className={`mx-auto max-w-md min-w-0 space-y-3 overflow-hidden rounded-2xl border-2 bg-white p-4 ${last?.correct===false?'border-amber-500':'border-gray-200'}`}>
   <LearningItemRenderer value={task.prompt} hideLabel/>{task.sample&&<LearningItemRenderer value={task.sample} hideLabel/>}<TransferButton label={dragLabel} disabled={busy} onSelect={()=>{setGuide(true);bucketsRef.current?.querySelector<HTMLButtonElement>('button')?.focus();}} onDrop={choose}>↕ {dragLabel}</TransferButton>
  </article>
  {guide&&<p role="status" className="text-center text-sm font-semibold text-primary-700">Hãy chạm trực tiếp vào một giỏ bên dưới để thả thẻ{task.label?` “${task.label}”`:''}.</p>}
  <div ref={bucketsRef} className={`grid grid-cols-2 gap-3 ${(task.options?.length||0)<=3?'md:grid-cols-3':'md:grid-cols-4'}`}>{task.options?.map(o=><button type="button" key={o.id} data-drop-id={o.id} className={`${button} flex min-h-32 min-w-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-b-3xl border-4 ${guide?'ring-2 ring-primary-300 border-primary-500':''}`} aria-label={`Giỏ ${o.presentation.content}`} disabled={busy} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(o.id);}} onClick={()=>choose(o.id)}>{o.presentation.icon?<Image unoptimized width={48} height={48} src={o.presentation.icon} alt="" aria-hidden="true" className="h-12 w-12 object-contain"/>:<Inbox className="mx-auto mb-1 h-7 w-7 text-primary-600" aria-hidden="true"/>}<LearningItemRenderer value={o.presentation} compact controls={false}/></button>)}</div>
  {last?.correct===false&&<p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 font-bold text-amber-800">Chưa đúng. Thẻ được giữ lại để bạn thử giỏ khác.</p>}
  {pending}
 </div>;
}
export function MemoryBoard({attempt,task,busy,send}:Omit<GameProps,'tasks'>&{task:AttemptTask}){
 const last=latest(attempt,task.id);const [hiddenEvent,setHiddenEvent]=useState('');const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const revealed=last?.pairMatched===false&&hiddenEvent!==last.eventId?last.revealedIds||[]:[];
 useEffect(()=>{
  if(timer.current)clearTimeout(timer.current);
  if(last?.revealedIds&&last.pairMatched===false)timer.current=setTimeout(()=>setHiddenEvent(last.eventId),1000);
  return()=>{if(timer.current)clearTimeout(timer.current);};
 },[last?.eventId,last?.pairMatched,last?.revealedIds]);
 const matched=last?.matchedIds||[];const open=[...(last?.openCardId?[last.openCardId]:[]),...revealed];
 const cards=task.cards||[];
 const missingAny=cards.some(c=>hasMissingMedia(c.presentation));
 const gridCols=cards.length<=6?'grid-cols-2 sm:grid-cols-3':cards.length===8?'grid-cols-2 sm:grid-cols-4':cards.length===10?'grid-cols-2 sm:grid-cols-5':'grid-cols-3 md:grid-cols-4';
 return <div className="space-y-4">
  <p className="font-bold" role="status">Đã ghép {matched.length/2}/{task.pairCount} cặp · {last?.moves||0} lượt lật</p>
  <p className="text-sm text-gray-600">Chọn hai thẻ để tìm cặp tương ứng. Không có đếm ngược.</p>
  {missingAny&&<p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Một số ảnh/video học liệu trong lượt này đang được bổ sung.</p>}
  {last?.pairMatched===true&&<p role="status" className="rounded-xl bg-emerald-50 px-4 py-2.5 font-bold text-emerald-700">✓ Đã tìm thấy một cặp đúng!</p>}
  {last?.pairMatched===false&&<p role="status" className="rounded-xl bg-amber-50 px-4 py-2.5 font-bold text-amber-800">Hai thẻ chưa khớp, hãy ghi nhớ vị trí và thử lại.</p>}
  <div className={`grid gap-3 ${gridCols}`}>{cards.map((card,i)=>{const face=matched.includes(card.id)||open.includes(card.id);return <article key={card.id} className={`flex min-h-44 min-w-0 flex-col justify-between overflow-hidden rounded-2xl border-2 p-3 transition-colors ${matched.includes(card.id)?'border-emerald-600 bg-emerald-50':face?'border-primary-500 bg-white shadow-sm':'border-primary-200 bg-white'}`}>
   {face?<><div className="flex min-w-0 flex-1 items-center justify-center"><LearningItemRenderer value={card.presentation} compact controls={false} hideLabel/></div><span className="mt-2 text-center text-xs font-bold text-gray-700">{matched.includes(card.id)?'✓ Đã tìm cặp':'Đang mở'}</span></>:<button type="button" aria-label={`Lật thẻ ${i+1}`} className={`${button} h-full min-h-36 bg-primary-50/50 text-4xl hover:bg-primary-100/70`} disabled={busy||revealed.length>0||taskDone(attempt,task)} onClick={()=>{void send(task,{action:'flip',cardId:card.id});}}>🃏</button>}
  </article>;})}</div>
 </div>;
}
