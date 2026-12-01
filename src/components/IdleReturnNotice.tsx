export function IdleReturnNotice({seconds}:{seconds:number}){
  return <section role="status" aria-live="polite" aria-atomic="true" aria-label="무조작 자동 복귀 안내" className="pointer-events-none fixed inset-x-0 top-1/3 z-[90] flex flex-col items-center gap-3 px-6 text-center font-bold text-white" style={{textShadow:'0 2px 12px rgba(8,22,31,.95), 0 1px 3px #10212b'}}>
    <p className="m-0 text-base">조작이 없어 타이틀로 돌아갑니다</p>
    <div className="flex items-baseline gap-2"><span className="font-mono text-7xl font-black leading-none tabular-nums">{seconds}</span><span className="text-base text-white/80">초</span></div>
    <p className="m-0 text-xs text-white/85">키를 누르거나 마우스를 움직이면 계속할 수 있어요</p>
  </section>;
}
