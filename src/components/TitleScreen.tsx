import React from 'react';
import { VEHICLE_SPECS } from '../game/rules';
import type { VehicleId } from '../game/types';

interface TitleScreenProps {
  selectedVehicle: VehicleId;
  bestScore: number;
  onSelectVehicle: (id: VehicleId) => void;
  onStart: () => void;
}

const VEHICLE_ORDER: VehicleId[] = ['hatch', 'muscle', 'monster'];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  selectedVehicle,
  bestScore,
  onSelectVehicle,
  onStart,
}) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none">
      {/* Left/Top Editorial Title Lockup & Vehicle Selector over negative space */}
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
        <div
          className="pointer-events-auto max-w-lg rounded-2xl p-6 border-2 border-slate-900/90 shadow-[0_12px_32px_rgba(15,23,42,0.45)]"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.86)' }}
        >
          {/* Bespoke inline SVG Title Lockup */}
          <svg
            viewBox="0 0 360 88"
            className="w-full h-auto mb-3"
            aria-label="SMASH CITY"
            role="img"
          >
            <defs>
              <filter id="hardShadow" x="-10%" y="-10%" width="120%" height="130%">
                <feDropShadow dx="0" dy="4" stdDeviation="0" floodColor="#0f172a" floodOpacity="1" />
              </filter>
            </defs>
            {/* Shield / Wheel Emblem */}
            <polygon
              points="18,12 58,12 68,44 38,76 8,44"
              fill="#f97316"
              stroke="#fef08a"
              strokeWidth="3"
              filter="url(#hardShadow)"
            />
            <circle cx="38" cy="40" r="15" fill="#1e293b" stroke="#f8fafc" strokeWidth="3" />
            <circle cx="38" cy="40" r="5" fill="#facc15" />
            <path d="M23 40 L53 40 M38 25 L38 55" stroke="#f8fafc" strokeWidth="2.5" />

            {/* Bold Geometric Wordmark */}
            <text
              x="84"
              y="46"
              fill="#fef08a"
              stroke="#0f172a"
              strokeWidth="5"
              paintOrder="stroke fill"
              fontFamily="'Chakra Petch', sans-serif"
              fontWeight="700"
              fontStyle="italic"
              fontSize="40"
              letterSpacing="1"
            >
              SMASH CITY
            </text>
            <text
              x="86"
              y="72"
              fill="#93c5fd"
              fontFamily="'Noto Sans KR', sans-serif"
              fontWeight="700"
              fontSize="14"
              letterSpacing="1.5"
            >
              LOW-POLY 오픈월드 카 시뮬레이터
            </text>
          </svg>

          {/* Vehicle Selection */}
          <div className="mb-4">
            <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-300 mb-2">
              <span>차량 선택 (CHOOSE RIDE)</span>
              {bestScore > 0 && (
                <span className="text-amber-300 font-bold tabular-nums">
                  최고 기록 {bestScore.toLocaleString()}
                </span>
              )}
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
                    className={`text-left rounded-xl p-2.5 border-2 transition-transform cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-slate-800 scale-[1.03]'
                        : 'border-slate-700 bg-slate-900/75 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <span
                        className="inline-block w-3 h-3 rounded-sm border border-white/40"
                        style={{ backgroundColor: `#${spec.color.toString(16).padStart(6, '0')}` }}
                      />
                      <span className="text-xs font-bold text-white truncate">{spec.koreanName}</span>
                    </div>
                    <div className="space-y-1 mt-1.5 text-[10px] text-slate-300">
                      <div className="flex items-center justify-between">
                        <span>속도</span>
                        <span className="text-amber-300 font-bold">{'■'.repeat(spec.speedRating)}{'□'.repeat(5 - spec.speedRating)}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>파괴</span>
                        <span className="text-orange-400 font-bold">{'■'.repeat(spec.powerRating)}{'□'.repeat(5 - spec.powerRating)}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-slate-300">
              {VEHICLE_SPECS[selectedVehicle].tagline}
            </p>
          </div>

          {/* Primary Start CTA */}
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="w-full py-3.5 px-6 rounded-xl bg-amber-400 hover:bg-amber-300 active:translate-y-0.5 text-slate-950 font-black text-lg tracking-wide border-2 border-slate-950 shadow-[0_4px_0_#0f172a] transition-colors cursor-pointer"
          >
            주행 시작 (PLAY)
          </button>
        </div>
      </div>

      {/* Single flat borderless control-hint line in bottom safe margin */}
      <div className="text-center">
        <p className="inline-block text-xs md:text-sm font-bold text-white hud-stroke tracking-wide">
          WASD / 방향키 주행 · Space 드리프트 · Shift 니트로 · C 시점 · R 차량복구 · Esc 일시정지
        </p>
      </div>
    </div>
  );
};
