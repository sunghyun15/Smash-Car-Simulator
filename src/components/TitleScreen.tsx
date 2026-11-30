import React from 'react';
import { motion } from 'motion/react';

interface TitleScreenProps {demolitionMode:boolean;onToggleDemolition:()=>void}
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
