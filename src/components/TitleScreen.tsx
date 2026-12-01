import React from 'react';
import { motion } from 'motion/react';

interface TitleScreenProps {demolitionMode:boolean;onToggleDemolition:()=>void}
function Keycap({children,small=false}:{children:React.ReactNode;small?:boolean}){
  return <kbd className={`inline-flex items-center justify-center rounded-[5px] border-2 border-white/90 font-extrabold leading-none text-white ${small?'h-6 w-6 text-sm sm:h-7 sm:w-7 sm:text-base':'h-11 min-w-[64px] px-3 text-[13px] sm:h-12 sm:min-w-[80px] sm:text-[15px]'}`}>{children}</kbd>;
}
export const TitleScreen: React.FC<TitleScreenProps> = ({demolitionMode,onToggleDemolition}) => (
  <>
  <motion.div
    className="pointer-events-none fixed inset-x-0 top-[7vh] z-20 flex justify-center"
    initial={{opacity:0,y:12}}
    animate={{opacity:1,y:0}}
    exit={{opacity:0,y:-100,filter:'blur(5px)'}}
    transition={{duration:.55,ease:[.22,1,.36,1]}}
  >
    <div className="flex flex-col items-center gap-3 text-[#f8f5eb]" style={{filter:'drop-shadow(0 2px 12px rgba(20,34,46,.3))'}}>
      <svg width="74" height="23" viewBox="0 0 74 23" fill="none" aria-hidden="true">
        <path d="M6 15h5l7-9h30l13 9h7M11 15v3h5m41 0h7v-3M23 6l-4 9h34L44 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        <circle cx="21" cy="18" r="3" stroke="currentColor" strokeWidth="1.8"/><circle cx="52" cy="18" r="3" stroke="currentColor" strokeWidth="1.8"/>
      </svg>
      <h1 className="m-0 text-[30px] font-semibold tracking-[-.035em] md:text-[40px]">Car Simulator</h1>
    </div>
  </motion.div>
  <motion.section
    aria-label="조작키 가이드"
    className="pointer-events-none fixed inset-x-0 bottom-[max(94px,10vh)] z-20 flex flex-col items-center px-6 text-white"
    style={{textShadow:'0 2px 7px rgba(10,24,34,.95)',filter:'drop-shadow(0 1px 3px rgba(10,24,34,.5))'}}
    initial={{opacity:0,y:12}}
    animate={{opacity:1,y:0}}
    exit={{opacity:0,y:18,transition:{duration:.2}}}
    transition={{duration:.55,delay:.12}}
  >
    <ul className="m-0 grid w-full max-w-[680px] grid-cols-4 gap-4 p-0 text-center text-[13px] font-bold sm:text-[15px]">
      <li className="flex list-none flex-col items-center gap-3">
        <div className="flex h-14 items-center justify-center sm:h-16" role="img" aria-label="방향키">
          <div className="grid grid-cols-3 gap-[3px]" aria-hidden="true"><span/><Keycap small>↑</Keycap><span/><Keycap small>←</Keycap><Keycap small>↓</Keycap><Keycap small>→</Keycap></div>
        </div>
        <span>주행</span>
      </li>
      <li className="flex list-none flex-col items-center gap-3"><div className="flex h-14 items-center sm:h-16"><Keycap>Shift</Keycap></div><span className="whitespace-nowrap">브레이크 · 드리프트</span></li>
      <li className="flex list-none flex-col items-center gap-3"><div className="flex h-14 items-center sm:h-16"><Keycap>Space</Keycap></div><span>점프</span></li>
      <li className="flex list-none flex-col items-center gap-3"><div className="flex h-14 items-center sm:h-16"><Keycap>Ctrl</Keycap></div><span>부스터</span></li>
    </ul>
    <p className="mb-0 mt-5 flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs font-semibold text-white/85 sm:text-[13px]"><span><b className="mr-1 font-extrabold text-white">C</b> 시점 변경</span><span><b className="mr-1 font-extrabold text-white">R</b> 차량 복구</span><span><b className="mr-1 font-extrabold text-white">Esc</b> 일시정지</span></p>
    <p className="mb-0 mt-4 text-sm font-bold tracking-wide sm:text-[15px]">방향키 또는 <span className="font-extrabold">Enter</span>로 주행 시작</p>
  </motion.section>
  <motion.button
    type="button"
    aria-pressed={demolitionMode}
    onClick={onToggleDemolition}
    className="fixed bottom-5 right-5 z-20 rounded-xl border px-4 py-2 text-left text-xs text-[#f8f5eb] cursor-pointer backdrop-blur-sm"
    style={{background:demolitionMode?'rgba(121,74,36,.88)':'rgba(23,37,48,.75)',borderColor:demolitionMode?'#e7b96b':'rgba(242,232,211,.32)'}}
    initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0,y:25}}
  >
    <span className="block font-semibold">도시 파괴 모드 · {demolitionMode?'켜짐':'꺼짐'}</span>
    <span className="block mt-1 text-[10px] opacity-70">큰 건물도 파괴 · 재시작 시 해제</span>
  </motion.button>
  </>
);
