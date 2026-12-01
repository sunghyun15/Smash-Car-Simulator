import {useId,type CSSProperties,type RefObject} from 'react';

export const DIAL_MAX_SPEED=240;

const ticks=Array.from({length:31},(_,index)=>{
  const angle=(150+index*8)*Math.PI/180,major=index%5===0;
  const point=(radius:number)=>({x:180+Math.cos(angle)*radius,y:120+Math.sin(angle)*radius});
  return {index,major,inner:point(major?108:112),outer:point(117),label:point(81)};
});
const speedArc='M 96.862 168 A 96 96 0 1 1 263.138 168';
const nitroArc='M 111 185 Q 180 222 249 185';
const clamp=(value:number)=>Math.max(0,Math.min(1,value));

interface Props {
  speed:number;
  nitroRatio:number;
  instrumentsRef:RefObject<HTMLDivElement|null>;
  speedTextRef:RefObject<HTMLSpanElement|null>;
}

export function DrivingInstruments({speed,nitroRatio,instrumentsRef,speedTextRef}:Props){
  const gradientId=useId();
  return <div ref={instrumentsRef} className="driving-instruments" role="group" aria-label="주행 계기판" style={{
    '--speed-ratio':clamp(speed/DIAL_MAX_SPEED),
    '--needle-angle':`${-120+240*clamp(speed/DIAL_MAX_SPEED)}deg`,
    '--nitro-ratio':clamp(nitroRatio),
  } as CSSProperties}>
    <svg viewBox="0 0 360 232" className="driving-instruments__dial" aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="96" y1="168" x2="264" y2="48" gradientUnits="userSpaceOnUse">
          <stop stopColor="#d7e8df"/><stop offset=".6" stopColor="#f4dfab"/><stop offset="1" stopColor="#efa66f"/>
        </linearGradient>
      </defs>
      <path d={speedArc} fill="none" stroke="rgba(214,236,227,.18)" strokeWidth="4" strokeLinecap="round"/>
      <path d={speedArc} pathLength="100" className="driving-instruments__speed-arc" fill="none" stroke={`url(#${gradientId})`} strokeWidth="4" strokeLinecap="round"/>
      {ticks.map(tick=><g key={tick.index}>
        <line x1={tick.inner.x} y1={tick.inner.y} x2={tick.outer.x} y2={tick.outer.y} stroke={tick.major?'#e3ede4':'rgba(219,235,228,.4)'} strokeWidth={tick.major?1.8:1}/>
        {tick.major&&<text x={tick.label.x} y={tick.label.y} fill="#dce5df" fontSize="10.5" fontWeight="600" textAnchor="middle" dominantBaseline="central">{tick.index*8}</text>}
      </g>)}
      <g className="driving-instruments__needle">
        <path d="M 176.5 38 L 180 25 L 183.5 38 Z" fill="#ffdc9a"/>
        <path d="M 180 37 L 180 58" stroke="#ffdc9a" strokeWidth="2" strokeLinecap="round"/>
      </g>
      <path d={nitroArc} fill="none" stroke="rgba(162,214,210,.2)" strokeWidth="6" strokeLinecap="round"/>
      <path d={nitroArc} pathLength="100" className="driving-instruments__nitro-arc" fill="none" stroke="#8fe3d7" strokeWidth="6" strokeLinecap="round"/>
    </svg>
    <div className="driving-instruments__speed" aria-label="속도">
      <span ref={speedTextRef} className="driving-instruments__number">{speed}</span>
      <span className="driving-instruments__unit">KM/H</span>
    </div>
    <div className="driving-instruments__nitro" role="meter" aria-label="부스터 잔량" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamp(nitroRatio)*100)}>
      <span className="driving-instruments__nitro-label"><svg viewBox="0 0 12 16" aria-hidden="true"><path d="M7 0 0 9h5l-1 7 8-10H7z" fill="currentColor"/></svg>부스터 <span className="driving-instruments__key">CTRL</span></span>
      <span className="driving-instruments__percent">{Math.round(clamp(nitroRatio)*100)}<span>%</span></span>
    </div>
    <div className="driving-instruments__hints"><span>SHIFT <span>브레이크</span></span><span>SPACE <span>점프</span></span></div>
  </div>;
}
