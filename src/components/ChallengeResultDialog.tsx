import {useState,type ReactNode} from 'react';
import {normalizeRaceName,RACE_NAME_LENGTH} from '../game/time-attack';

interface Props {title:string;value:string;detail?:ReactNode;suggestedName:string;onSaveRecord:(name:string)=>void}
export function ChallengeResultDialog({title,value,detail,suggestedName,onSaveRecord}:Props){
  const [name,setName]=useState(suggestedName);
  return <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 p-6 backdrop-blur-sm">
    <form role="dialog" aria-modal="true" aria-labelledby="challenge-result-title" onSubmit={event=>{event.preventDefault();const value=normalizeRaceName(name);if(value)onSaveRecord(value);}} onKeyDown={event=>{
      if(event.key!=='Tab')return;const fields=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled)'));const first=fields[0],last=fields.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }} className="w-full max-w-sm rounded-2xl border border-white/20 bg-[#172d38] p-7 text-white shadow-2xl">
      <h2 id="challenge-result-title" className="text-lg font-black tracking-wide text-[#e4f6ed]">{title}</h2>
      <div className="mt-2 font-mono text-4xl font-black tabular-nums text-[#ffe9b1]">{value}</div>
      {detail&&<p className="mt-2 text-sm text-slate-200">{detail}</p>}
      <label htmlFor="challenge-driver-name" className="mb-2 mt-6 block text-sm font-bold">기록에 남길 이름</label>
      <input id="challenge-driver-name" name="driverName" value={name} onChange={event=>setName(event.target.value)} autoFocus required maxLength={RACE_NAME_LENGTH} autoComplete="nickname" placeholder="이름을 입력하세요" className="w-full rounded-lg border border-white/30 bg-black/20 px-4 py-3 text-lg outline-none focus:border-teal-200 focus:ring-2 focus:ring-teal-200/25" />
      <p className="mb-5 mt-2 text-xs text-slate-300">최대 {RACE_NAME_LENGTH}자 · 이 기기의 순위 전광판에 저장됩니다.</p>
      <button type="submit" disabled={!normalizeRaceName(name)} className="w-full rounded-lg bg-[#d7f1e5] px-4 py-3 font-black text-[#183442] disabled:cursor-default disabled:opacity-40">기록 저장 · 자유주행으로</button>
    </form>
  </div>;
}
