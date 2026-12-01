import {DESTRUCTION_DURATION,type DestructionSnapshot} from '../game/destruction-mission';
import {ChallengeResultDialog} from './ChallengeResultDialog';

const durationLabel=DESTRUCTION_DURATION%60===0?`${DESTRUCTION_DURATION/60}분`:`${DESTRUCTION_DURATION}초`;

export function DestructionMissionHud({mission,onSaveRecord}:{mission?:DestructionSnapshot;onSaveRecord:(name:string)=>void}){
  if(!mission)return null;
  if(mission.phase==='idle')return mission.ready?<span className="sr-only" role="status">기물 파괴 미션 · Enter로 시작 · 제한 시간 {durationLabel}</span>:null;
  if(mission.phase==='finished')return <ChallengeResultDialog title={mission.result?.newBest?'NEW BEST · SMASH RUSH':'SMASH RUSH · FINISH'} value={`${mission.result?.score.toLocaleString()??0}점`} detail={`${mission.result?.destroyed??0}개 파괴 · ${mission.result?.rank??'-'}위`} suggestedName={mission.suggestedName} onSaveRecord={onSaveRecord}/>;
  if(mission.phase==='staging'||mission.phase==='returning')return null;
  const showObjective=mission.phase==='countdown'||mission.remaining>DESTRUCTION_DURATION-4;
  return <>
    <section aria-label="기물 파괴 미션" className="pointer-events-none fixed left-1/2 top-8 z-20 -translate-x-1/2 text-center text-white drop-shadow-[0_2px_5px_rgba(9,22,32,.9)]">
      <div className="mb-1 text-xs font-bold tracking-widest text-[#f0cf98]">SMASH RUSH · {durationLabel}</div>
      <div role="timer" className={`font-mono text-5xl font-black tabular-nums ${mission.remaining<=5?'text-[#ffad91]':'text-[#fff2ce]'}`}>{Math.ceil(mission.remaining)}<span className="ml-1 text-base">초</span></div>
      <div className="mt-2 text-xl font-black tabular-nums">{mission.score.toLocaleString()}점 <span className="ml-2 text-xs text-[#e0f6ef]">{mission.destroyed}개 파괴</span></div>
    </section>
    {showObjective&&<p role="status" className="pointer-events-none fixed inset-x-0 top-[25%] z-20 text-center text-xl font-black text-white drop-shadow-[0_2px_6px_rgba(9,22,32,.95)]">최대한 많은 기물을 파괴하세요</p>}
    {(mission.phase==='countdown'||mission.go)&&<div aria-live="polite" className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center text-[112px] font-black tabular-nums text-[#fff0c5] drop-shadow-[0_5px_16px_rgba(0,0,0,.6)]">{mission.phase==='countdown'?mission.countdown:'GO'}</div>}
  </>;
}
