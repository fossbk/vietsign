"use client";
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Inbox} from 'lucide-react';
import {AttemptEvent,AttemptFeedback,AttemptTask,CurriculumAttempt} from '@/domain/entities/Curriculum';
import {CountingPrompt,LearningItemRenderer} from './LearningItemRenderer';
import {taskDone} from './useCurriculumAttempt';

export type Answer=AttemptFeedback&{eventId:string;taskId:string};
export type Send=(task:AttemptTask,input:Omit<AttemptEvent,'eventId'|'taskId'>)=>Promise<AttemptFeedback|undefined>;
export interface GameProps {attempt:CurriculumAttempt;tasks:AttemptTask[];busy:boolean;send:Send}
export const button='min-h-12 rounded-xl border-2 border-primary-300 bg-white px-4 py-3 font-bold transition-colors hover:bg-primary-50 focus-visible:outline-4 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';
export const primaryButton='min-h-12 rounded-xl border-2 border-primary-600 bg-primary-600 px-4 py-3 font-bold text-white transition-colors hover:bg-primary-700 hover:border-primary-700 focus-visible:outline-4 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';
export const subtleButton='min-h-12 rounded-xl border-2 border-gray-300 bg-white px-4 py-3 font-semibold text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-4 focus-visible:outline-primary-600 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none';
const latest=(a:CurriculumAttempt,id:string)=>a.answers.filter(r=>r.taskId===id).at(-1);

/** Mouse drag, touch drag and keyboard tap-to-place share one target action. */
export function TransferButton({label,disabled,onSelect,onDrop,onDragBegin,dragValue,children}:{label:string;disabled:boolean;onSelect:()=>void;onDrop:(id:string)=>void;onDragBegin?:()=>void;dragValue?:string;children?:React.ReactNode}){
 const gesture=useRef<{x:number;y:number;dragged:boolean}|null>(null);
 return <button type="button" aria-label={label} disabled={disabled} draggable={!disabled} onDragStart={e=>{e.dataTransfer.setData('text/plain',label);if(dragValue)e.dataTransfer.setData('application/vietsign-transfer',dragValue);(onDragBegin||onSelect)();}} onPointerDown={e=>{if(e.pointerType==='touch'){gesture.current={x:e.clientX,y:e.clientY,dragged:false};e.currentTarget.setPointerCapture(e.pointerId);}}}
  onPointerMove={e=>{if(gesture.current&&Math.hypot(e.clientX-gesture.current.x,e.clientY-gesture.current.y)>8)gesture.current.dragged=true;}}
  onPointerCancel={()=>{gesture.current=null;}}
  onPointerUp={e=>{const g=gesture.current;if(g?.dragged){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-drop-id]');if(target?.dataset.dropId)onDrop(target.dataset.dropId);e.preventDefault();}}}
  onClick={()=>{if(!gesture.current?.dragged)onSelect();gesture.current=null;}}
  className={`${button} touch-none`}>{children||label}</button>;
}
export function FlipCards({attempt,tasks,busy,send}:GameProps){
 const [open,setOpen]=useState<Set<string>>(new Set());
 return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{tasks.map(t=>{const isOpen=open.has(t.id),viewed=taskDone(attempt,t);return <article key={t.id} className={`flex flex-col justify-between gap-3 rounded-2xl border-2 p-4 transition-colors ${viewed?'border-emerald-500 bg-emerald-50/30':'border-gray-200 bg-white'}`}>
  <h3 className="font-bold text-gray-900">{t.label||t.id}{viewed?' · ✓ Đã xem':''}</h3>
  <div className="flex-1 flex items-center justify-center">{isOpen?<LearningItemRenderer value={t.sample||t.prompt}/>:<LearningItemRenderer value={t.prompt}/>}</div>
  <button type="button" className={`${isOpen?subtleButton:primaryButton} w-full`} disabled={busy} onClick={()=>{
   const opening=!isOpen;setOpen(prev=>{const next=new Set(prev);if(opening)next.add(t.id);else next.delete(t.id);return next;});
   if(opening&&!viewed&&!t.sample?.missing)void send(t,{action:'view'});
  }}>{isOpen?'Úp thẻ':`Lật thẻ ${t.label||t.id}`}</button>
 </article>;})}</div>;
}
export function MatchingBoard({attempt,tasks,busy,send}:GameProps){
 const [selected,setSelected]=useState<string|null>(null);const box=useRef<HTMLDivElement>(null);const left=useRef<Record<string,HTMLElement|null>>({}),right=useRef<Record<string,HTMLElement|null>>({});
 const [lines,setLines]=useState<Array<{key:string;d:string}>>([]);const puzzle=attempt.config.game_type==='JigsawPuzzleGame';
 const options=tasks[0]?.options||[];const solved=tasks.filter(t=>taskDone(attempt,t));const selectedTask=tasks.find(t=>t.id===selected);
 const matches=solved.map(t=>({task:t,answer:attempt.answers.filter(a=>a.taskId===t.id&&a.correct).at(-1)}));
 const used=new Set(matches.flatMap(m=>m.answer?.choiceIds||[]));
 const key=matches.map(m=>`${m.task.id}:${m.answer?.choiceIds?.[0]}`).join('|');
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
 const connect=async(t:AttemptTask,id:string)=>{const result=await send(t,{choiceIds:[id]});if(result)setSelected(null);};
 return <div className="space-y-4">
  <p className="text-sm text-gray-700">{puzzle?'Chọn hoặc kéo một mảnh hình sang mảnh từ tương ứng. Ghép sai, mảnh vẫn ở vị trí cũ.':'Chọn một thẻ bên trái rồi chọn thẻ tương ứng bên phải.'}</p>
  {selectedTask&&<p role="status" className="rounded-xl border border-primary-200 bg-primary-50 px-4 py-2.5 text-sm font-semibold text-primary-900">Đang chọn vế trái — chạm nút “Ghép vào đây” ở cột bên phải để nối.</p>}
  <div ref={box} className="relative grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-8 md:gap-x-14">
   {!puzzle&&<svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">{lines.map(l=><path key={l.key} d={l.d} fill="none" stroke="#059669" strokeWidth="3"/>)}</svg>}
   <div className="space-y-3">{tasks.map(t=><article ref={el=>{left.current[t.id]=el;}} key={t.id} className={`relative flex flex-col justify-between gap-2 border-2 p-3 transition-colors ${puzzle?'rounded-l-3xl border-dashed':'rounded-xl'} ${selected===t.id?'border-primary-600 bg-primary-50/40 ring-2 ring-primary-200':taskDone(attempt,t)?'border-emerald-600 bg-emerald-50':'border-gray-200 bg-white'}`}>
    {puzzle&&<span aria-hidden="true" className={`absolute -right-3 top-1/2 h-6 w-6 rounded-full border-2 border-dashed ${taskDone(attempt,t)?'border-emerald-600 bg-emerald-50':'border-gray-300 bg-white'}`}/>}
    <LearningItemRenderer value={t.prompt} compact/>
    {puzzle&&taskDone(attempt,t)&&<p className="rounded-r-2xl bg-emerald-100 p-3 font-bold">✓ Hai mảnh đã ghép: {options.find(o=>o.id===matches.find(m=>m.task.id===t.id)?.answer?.choiceIds?.[0])?.presentation.content||t.label}</p>}
    <TransferButton label={`Chọn vế trái ${t.label||t.id}`} dragValue={t.id} disabled={busy||taskDone(attempt,t)} onDragBegin={()=>{}} onSelect={()=>setSelected(prev=>prev===t.id?null:t.id)} onDrop={id=>{void connect(t,id);}}>{taskDone(attempt,t)?'✓ Đã ghép':selected===t.id?'✓ Đang chọn (chạm để hủy)':'Chọn / kéo mảnh'}</TransferButton>
   </article>)}</div>
   <div className="space-y-3">{options.map(o=><article ref={el=>{right.current[o.id]=el;}} key={o.id} data-drop-id={o.id} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const source=tasks.find(t=>t.id===e.dataTransfer.getData('application/vietsign-transfer'))||selectedTask;if(source&&!used.has(o.id)&&!taskDone(attempt,source))void connect(source,o.id);}} className={`flex flex-col justify-between gap-2 border-2 p-3 transition-colors ${puzzle?'rounded-r-3xl border-dashed':'rounded-xl'} ${used.has(o.id)?'border-emerald-600 bg-emerald-50':selectedTask?'border-primary-200 bg-white hover:border-primary-500':'border-gray-200 bg-white'}`}>
    <LearningItemRenderer value={o.presentation} compact/>
    <button type="button" className={selectedTask&&!used.has(o.id)?primaryButton:button} disabled={busy||used.has(o.id)} aria-disabled={!selectedTask||busy||used.has(o.id)} onClick={()=>{if(selectedTask)void connect(selectedTask,o.id);}} aria-label={`Ghép với ${o.presentation.label||o.presentation.content||'thẻ phải'}`}>{used.has(o.id)?'✓ Hai mảnh đã ghép':'Ghép vào đây'}</button>
   </article>)}</div>
  </div>
  {solved.length>0&&<p role="status" className="font-semibold text-emerald-700">Đã ghép đúng {solved.length}/{tasks.length} cặp.</p>}
 </div>;
}
export function TaskSteps({attempt,tasks,busy,children}:GameProps&{children:(task:AttemptTask,index:number)=>React.ReactNode}){
 const [index,setIndex]=useState(()=>{const n=tasks.findIndex(t=>!taskDone(attempt,t));return n<0?0:n;});const current=tasks[index];const currentDone=taskDone(attempt,current);
 return <div className="space-y-4">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <p className="font-bold text-gray-800">Mục {index+1}/{tasks.length}</p>
   <div className="flex flex-wrap gap-1.5" aria-hidden="true">{tasks.map((t,i)=>{const done=taskDone(attempt,t);return <button type="button" key={t.id} tabIndex={-1} onClick={()=>setIndex(i)} className={`h-2.5 rounded-full transition-all ${i===index?'w-6 bg-primary-600':done?'w-2.5 bg-emerald-500':'w-2.5 bg-gray-200'}`}/>;})}</div>
  </div>
  {children(current,index)}
  <div className="flex justify-between gap-3 pt-2 border-t border-gray-100"><button type="button" className={subtleButton} disabled={busy||index===0} onClick={()=>setIndex(i=>i-1)}>← Mục trước</button>
  {index<tasks.length-1&&<button type="button" className={currentDone?primaryButton:button} disabled={busy||!currentDone} onClick={()=>setIndex(i=>i+1)}>Mục tiếp theo →</button>}</div>
 </div>;
}
export function QuizTask({attempt,task,busy,send}:Omit<GameProps,'tasks'>&{task:AttemptTask}){
 const [selected,setSelected]=useState<string|null>(null);const last=latest(attempt,task.id);const done=taskDone(attempt,task);const counted=[...new Set(attempt.answers.filter(a=>a.taskId===task.id).flatMap(a=>a.countedIds||[]))];
 const hint=last?.correct===false&&!done;const ready=!task.requireCount||counted.length===task.prompt.count;
 return <div className="space-y-5">
  {task.prompt.type==='counting'&&!task.prompt.missing?<CountingPrompt value={task.prompt} countedIds={counted} onCount={id=>{void send(task,{action:'count',objectId:id});}} disabled={busy||done}/>:<LearningItemRenderer value={task.prompt} hint={hint} replayToken={hint?(last?.tries||0):0}/>}
  <fieldset disabled={busy||done||!ready} className="grid gap-4 md:grid-cols-3"><legend className="mb-3 font-semibold text-gray-800">{ready?'Chọn đáp án phù hợp':'Đếm đủ các vật trước khi chọn đáp án'}</legend>
   {task.options?.map(o=>{const isCorrectOption=last?.correctOptionIds?.includes(o.id),isSelected=selected===o.id;return <article key={o.id} className={`flex flex-col justify-between gap-3 rounded-2xl border-2 p-3 transition-colors ${isCorrectOption?'border-emerald-600 bg-emerald-50/40':isSelected?'border-primary-600 bg-primary-50/30 ring-2 ring-primary-100':'border-gray-200 bg-white'}`}>
    <LearningItemRenderer value={o.presentation} hint={hint&&last?.choiceIds?.includes(o.id)} replayToken={hint&&last?.choiceIds?.includes(o.id)?last.tries||0:0}/>
    <button type="button" aria-pressed={isSelected} aria-label={`Chọn đáp án ${o.presentation.label||o.presentation.content||o.id}`} className={`${isSelected?primaryButton:button} w-full`} onClick={()=>setSelected(o.id)}>{isCorrectOption?'✓ Đáp án đúng':isSelected?'✓ Đã chọn':'Chọn thẻ này'}</button>
   </article>;})}
  </fieldset>
  {!done&&<button type="button" className={`${primaryButton} w-full`} disabled={busy||!selected||!ready} onClick={()=>{if(selected)void send(task,{choiceIds:[selected]});}}>Kiểm tra đáp án</button>}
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
 });const [selected,setSelected]=useState<string|null>(null);
 const done=taskDone(attempt,task);const place=(id:string,index?:number)=>{if(busy||done)return;setSlots(prev=>{const next=prev.map((old,i)=>locked[i]||old);const target=index??next.findIndex(v=>v===null);if(target<0||locked[target]||next.includes(id))return next;next[target]=id;return next;});setSelected(null);};
 const options=task.options||[];
 useEffect(()=>{if(done)sessionStorage.removeItem(draftKey);else sessionStorage.setItem(draftKey,JSON.stringify(slots));},[draftKey,done,slots]);
 return <div className="space-y-5"><LearningItemRenderer value={task.prompt}/><p>Chọn hoặc kéo thẻ vào ô trống. Các ô có khóa sẽ được giữ lại.</p>
  <div className="flex flex-wrap items-end gap-2">{slots.map((id,index)=><div key={index} style={task.staircase?{paddingBottom:Math.min(index*7,63)}:undefined}>
   <div data-drop-id={String(index)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const dragged=e.dataTransfer.getData('application/vietsign-option');if(dragged)place(dragged,index);else if(selected)place(selected,index);}} className={`min-w-20 space-y-2 rounded-xl border-2 border-dashed p-2 ${locked[index]?'border-emerald-600 bg-emerald-50':''}`}>
    {id&&<LearningItemRenderer value={options.find(o=>o.id===id)!.presentation} compact/>}
    <button type="button" aria-label={`Ô ${index+1}${locked[index]?' cố định':''}`} disabled={busy||done||!!locked[index]} onClick={()=>{if(selected)place(selected,index);else setSlots(v=>v.map((value,i)=>i===index?null:value));}} className={button}>{locked[index]?'🔒 ':''}Ô {index+1}{id&&!locked[index]?' · Lấy thẻ ra':''}</button>
   </div>
  </div>)}</div>
  <div className="flex flex-wrap gap-3">{options.filter(o=>!slots.includes(o.id)).map(o=><div key={o.id} draggable={!busy&&!done} onDragStart={e=>{e.dataTransfer.setData('application/vietsign-option',o.id);setSelected(o.id);}}>
   <LearningItemRenderer value={o.presentation} compact/><TransferButton label={`Chọn thẻ ${o.presentation.label||o.presentation.content}`} disabled={busy||done} onDragBegin={()=>setSelected(o.id)} onSelect={()=>{setSelected(o.id);place(o.id);}} onDrop={slot=>place(o.id,Number(slot))}>Chọn thẻ {o.presentation.label||o.presentation.content}</TransferButton>
  </div>)}</div>
  {!done&&<button type="button" className={primaryButton} disabled={busy||slots.includes(null)} onClick={()=>{void send(task,{choiceIds:slots as string[]});}}>Kiểm tra thứ tự</button>}
  {last?.correct===false&&task.keepCorrect&&<p role="status">Các ô đúng được khóa. Chạm ô sai để lấy thẻ ra rồi xếp lại.</p>}
 </div>;
}
export function BucketBoard({attempt,tasks,busy,send}:GameProps){
 const [guide,setGuide]=useState(false);
 const blocked=tasks.filter(t=>t.blockedReason);const pending=<>{blocked.map(t=><p key={t.id} role="status" className="rounded-xl border border-amber-400 bg-amber-50 p-4"><strong>{t.label}</strong>: {t.blockedReason}</p>)}</>;
 const remaining=tasks.filter(t=>!t.blockedReason&&!taskDone(attempt,t)).length;
 const task=tasks.find(t=>!t.blockedReason&&!taskDone(attempt,t));if(!task)return <div className="space-y-3"><p className="rounded-xl bg-emerald-50 p-5 font-bold">{blocked.length?'Đã xử lý các mục có giỏ; còn mục chờ biên tập.':'✓ Đã phân loại đủ các thẻ trong lượt.'}</p>{pending}</div>;
 const choose=(id:string)=>{setGuide(false);void send(task,{choiceIds:[id]});};const last=latest(attempt,task.id);
 return <div className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-700">Chạm vào giỏ hoặc kéo thẻ vào giỏ tương ứng.</p><span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-700">Còn {remaining} thẻ</span></div><article className={`mx-auto max-w-md space-y-3 rounded-2xl border-2 bg-white p-4 ${last?.correct===false?'border-amber-500':'border-gray-200'}`}>
  <LearningItemRenderer value={task.prompt}/>{task.sample&&<LearningItemRenderer value={task.sample}/>}<TransferButton label={`Kéo thẻ ${task.label}`} disabled={busy} onSelect={()=>setGuide(true)} onDrop={choose}>↕ Kéo thẻ {task.label}</TransferButton>
 </article>
 {guide&&<p role="status" className="text-center text-sm font-semibold text-primary-700">Hãy chạm trực tiếp vào một giỏ bên dưới để thả thẻ “{task.label}”.</p>}
 <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{task.options?.map(o=><button type="button" key={o.id} data-drop-id={o.id} className={`${button} min-h-32 rounded-b-3xl border-4 ${guide?'ring-2 ring-primary-300 border-primary-500':''}`} aria-label={`Giỏ ${o.presentation.content}`} disabled={busy} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(o.id);}} onClick={()=>choose(o.id)}><Inbox className="mx-auto mb-1 h-7 w-7 text-primary-600" aria-hidden="true"/><LearningItemRenderer value={o.presentation} compact controls={false}/></button>)}</div>
 {last?.correct===false&&<p role="status" className="text-amber-800">Chưa đúng. Thẻ được giữ lại để bạn thử giỏ khác.</p>}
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
 return <div className="space-y-4"><p className="font-bold" role="status">Đã ghép {matched.length/2}/{task.pairCount} cặp · {last?.moves||0} lượt lật</p><p className="text-sm text-gray-600">Chọn hai thẻ để tìm cặp tương ứng. Không có đếm ngược.</p>
 <div className="grid grid-cols-3 gap-3 md:grid-cols-4">{task.cards?.map((card,i)=>{const face=matched.includes(card.id)||open.includes(card.id);return <article key={card.id} className={`flex min-h-44 flex-col justify-between rounded-2xl border-2 p-3 transition-colors ${matched.includes(card.id)?'border-emerald-600 bg-emerald-50':face?'border-primary-500 bg-white shadow-sm':'border-primary-200 bg-white'}`}>
  {face?<><div className="flex-1 flex items-center justify-center"><LearningItemRenderer value={card.presentation} compact controls={false}/></div><span className="mt-2 text-center text-xs font-bold text-gray-700">{matched.includes(card.id)?'✓ Đã tìm cặp':'Đang xem'}</span></>:<button type="button" aria-label={`Lật thẻ ${i+1}`} className={`${button} h-full min-h-36 bg-primary-50/50 text-4xl hover:bg-primary-100/70`} disabled={busy||revealed.length>0||taskDone(attempt,task)} onClick={()=>{void send(task,{action:'flip',cardId:card.id});}}>🃏</button>}
 </article>;})}</div></div>;
}
