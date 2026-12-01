import {useState} from 'react';
import type {TimeAttackSnapshot} from '../game/time-attack';
import {formatRaceTime,normalizeRaceName,RACE_NAME_LENGTH} from '../game/time-attack';

interface Props {race?:TimeAttackSnapshot;onSaveRecord:(name:string)=>void}
function RaceResultDialog({race,onSaveRecord}:{race:TimeAttackSnapshot;onSaveRecord:Props['onSaveRecord']}){
  const [name,setName]=useState(race.suggestedName);
  return <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 p-6 backdrop-blur-sm">
    <form role="dialog" aria-modal="true" aria-labelledby="race-result-title" onSubmit={event=>{event.preventDefault();const value=normalizeRaceName(name);if(value)onSaveRecord(value);}} onKeyDown={event=>{
      if(event.key!=='Tab')return;const fields=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled)'));const first=fields[0],last=fields.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    }} className="w-full max-w-sm rounded-2xl border border-white/20 bg-[#172d38] p-7 text-white shadow-2xl">
      <h2 id="race-result-title" className="text-lg font-black tracking-wide text-[#e4f6ed]">{race.result?.newBest?'NEW BEST':'FINISH'}</h2>
      <div className="mb-6 mt-2 font-mono text-4xl font-black tabular-nums text-[#ffe9b1]">{formatRaceTime(race.result?.timeMs??0)}</div>
      <label htmlFor="race-driver-name" className="mb-2 block text-sm font-bold">기록에 남길 이름</label>
      <input id="race-driver-name" name="driverName" value={name} onChange={event=>setName(event.target.value)} autoFocus required maxLength={RACE_NAME_LENGTH} autoComplete="nickname" placeholder="이름을 입력하세요" className="w-full rounded-lg border border-white/30 bg-black/20 px-4 py-3 text-lg outline-none focus:border-teal-200 focus:ring-2 focus:ring-teal-200/25" />
      <p className="mb-5 mt-2 text-xs text-slate-300">최대 {RACE_NAME_LENGTH}자 · 이 기기의 순위 전광판에 저장됩니다.</p>
      <button type="submit" disabled={!normalizeRaceName(name)} className="w-full rounded-lg bg-[#d7f1e5] px-4 py-3 font-black text-[#183442] disabled:cursor-default disabled:opacity-40">기록 저장 · 자유주행으로</button>
    </form>
  </div>;
}
export function TimeAttackHud({race,onSaveRecord}:Props){
  if(!race)return null;
  if(race.phase==='idle')return race.ready?<span className="sr-only" role="status">타임어택 시작 구역 · Enter를 눌러 시작</span>:null;
  if(race.phase==='finished')return <RaceResultDialog race={race} onSaveRecord={onSaveRecord}/>;
  if(race.phase==='staging'||race.phase==='returning')return null;
  return <>
    <section aria-label="타임어택" className="pointer-events-none fixed left-1/2 top-8 z-20 -translate-x-1/2 text-center text-white drop-shadow-[0_2px_5px_rgba(9,22,32,.9)]">
      <div role="timer" aria-live="off" className="font-mono text-[clamp(30px,4vw,46px)] font-black leading-none tracking-tight tabular-nums text-[#fff2ce]">{formatRaceTime(race.elapsedMs)}</div>
      <div aria-live="polite" className="mt-2 text-sm font-bold tracking-wide text-[#e0f6ef]">체크포인트 {race.checkpoint} / {race.total}</div>
    </section>
    {(race.phase==='countdown'||race.go)&&<div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center text-white" aria-live="polite">
      <div className="text-[112px] font-black leading-none tabular-nums text-[#fff0c5] drop-shadow-[0_5px_16px_rgba(0,0,0,.6)]">{race.phase==='countdown'?race.countdown:'GO'}</div>
    </div>}
  </>;
}
