import React from 'react';
import type { HudSnapshot } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  hud,
  onResume,
  onRestart,
  onReturnToTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.58)' }}
      role="dialog"
      aria-modal="true"
      aria-label="일시정지"
    >
      <div
        className="w-full max-w-md rounded-2xl p-6 border-2 border-slate-950 shadow-[0_14px_0_rgba(15,23,42,0.9)]"
        style={{ backgroundColor: '#1e293b' }}
      >
        <h2 className="text-3xl font-black text-amber-300 tracking-wide mb-1">
          일시정지 (PAUSED)
        </h2>
        <p className="text-sm text-slate-300 mb-4">
          도시 전체를 질주하며 다양한 구조물과 거리를 자유롭게 탐험하세요.
        </p>

        {/* Stat Tiles */}
        <div className="grid grid-cols-3 gap-2.5 mb-5">
          <div className="rounded-xl bg-slate-900/90 p-3 border border-slate-700 text-center">
            <div className="text-[10px] font-bold text-slate-400 uppercase">현재 점수</div>
            <div className="text-xl font-black text-amber-300 tabular-nums mt-0.5">
              {hud.score.toLocaleString()}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/90 p-3 border border-slate-700 text-center">
            <div className="text-[10px] font-bold text-slate-400 uppercase">파괴 오브젝트</div>
            <div className="text-xl font-black text-orange-400 tabular-nums mt-0.5">
              {hud.propsSmashed}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900/90 p-3 border border-slate-700 text-center">
            <div className="text-[10px] font-bold text-slate-400 uppercase">최고 기록</div>
            <div className="text-xl font-black text-sky-300 tabular-nums mt-0.5">
              {hud.bestScore.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-base border-2 border-slate-950 shadow-[0_3px_0_#0f172a] cursor-pointer"
          >
            계속 주행 (RESUME)
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-sm border-2 border-slate-950 cursor-pointer"
            >
              처음부터 재시작
            </button>
            <button
              type="button"
              onClick={onReturnToTitle}
              className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm border-2 border-slate-950 cursor-pointer"
            >
              타이틀 화면으로
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
