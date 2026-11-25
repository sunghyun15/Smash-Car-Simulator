import React from 'react';
import { VEHICLE_SPECS } from '../game/rules';
import type { HudSnapshot, VehicleId } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  selectedVehicle: VehicleId;
  onSelectVehicle: (id: VehicleId) => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnToTitle: () => void;
}

const VEHICLE_ORDER: VehicleId[] = ['hatch', 'muscle', 'monster'];

export const StatusModal: React.FC<StatusModalProps> = ({
  hud,
  selectedVehicle,
  onSelectVehicle,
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
          무제한 내구도로 도시 전체를 자유롭게 질주하고 파괴하세요.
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

        {/* Mid-game Instant Vehicle Swap */}
        <div className="mb-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300 mb-2">
            차량 즉시 교체 (SWITCH RIDE)
          </div>
          <div className="grid grid-cols-3 gap-2">
            {VEHICLE_ORDER.map((vid) => {
              const spec = VEHICLE_SPECS[vid];
              const active = selectedVehicle === vid;
              return (
                <button
                  key={vid}
                  type="button"
                  onClick={() => onSelectVehicle(vid)}
                  className={`rounded-xl px-2.5 py-2 border-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-400 bg-slate-800'
                      : 'border-slate-700 bg-slate-900/75 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-sm border border-white/40 shrink-0"
                      style={{ backgroundColor: `#${spec.color.toString(16).padStart(6, '0')}` }}
                    />
                    <span className="text-xs font-bold text-white truncate">{spec.koreanName}</span>
                  </div>
                </button>
              );
            })}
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
              차량 선택 화면으로
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
