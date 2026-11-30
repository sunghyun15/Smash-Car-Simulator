import React from 'react';
import { VEHICLE_SPECS } from '../game/rules';

interface TitleScreenProps {
  bestScore: number;
  onStart: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  bestScore,
  onStart,
}) => {
  const spec = VEHICLE_SPECS.hatch;

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none">
      {/* Left/Top Editorial Title Lockup & Flagship Vehicle Card over negative space */}
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
        <div
          className="pointer-events-auto max-w-md rounded-2xl p-6 border-2 border-slate-900/90 shadow-[0_12px_32px_rgba(15,23,42,0.45)]"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.86)' }}
        >
          {/* Bespoke inline SVG Title Lockup */}
          <svg
            viewBox="0 0 380 88"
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
              fontSize="12.5"
              letterSpacing="0.4"
            >
              오픈월드 시티 드라이빙 &amp; 스매시 시뮬레이터
            </text>
          </svg>

          {/* Single Flagship Vehicle Card */}
          <div className="mb-4 rounded-xl p-3.5 border border-slate-700/90 bg-slate-900/75">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2">
                <span
                  className="inline-block w-3.5 h-3.5 rounded-sm border border-white/40"
                  style={{ backgroundColor: `#${spec.color.toString(16).padStart(6, '0')}` }}
                />
                <span className="text-sm font-black text-white">{spec.koreanName}</span>
              </div>
              {bestScore > 0 && (
                <span className="text-xs text-amber-300 font-bold tabular-nums">
                  최고 기록 {bestScore.toLocaleString()}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 mb-2.5">{spec.tagline}</p>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-300">
              <div className="flex items-center justify-between bg-slate-800/80 rounded-lg px-2 py-1">
                <span>최고속도</span>
                <span className="text-amber-300 font-bold tabular-nums">{spec.maxSpeedKmh}</span>
              </div>
              <div className="flex items-center justify-between bg-slate-800/80 rounded-lg px-2 py-1">
                <span>파괴배율</span>
                <span className="text-orange-400 font-bold tabular-nums">x{spec.smashMultiplier.toFixed(1)}</span>
              </div>
              <div className="flex items-center justify-between bg-slate-800/80 rounded-lg px-2 py-1">
                <span>드리프트</span>
                <span className="text-sky-300 font-bold">{'■'.repeat(spec.driftRating)}</span>
              </div>
            </div>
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
