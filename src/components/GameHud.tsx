import React, { useEffect, useRef } from 'react';
import type { BuildingRect, HudSnapshot, MinimapData } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  minimapRects: BuildingRect[];
  minimapRef: React.MutableRefObject<MinimapData | null>;
  speedTextRef: React.RefObject<HTMLSpanElement | null>;
  nitroBarRef: React.RefObject<HTMLDivElement | null>;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onFlipCar: () => void;
  onPause: () => void;
}

const CAMERA_LABELS: Record<HudSnapshot['cameraPreset'], string> = {
  chase: '3인칭',
  close: '근접 3인칭',
  far: '원거리 3인칭',
};

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  muted,
  minimapRects,
  minimapRef,
  speedTextRef,
  nitroBarRef,
  onToggleMute,
  onCycleCamera,
  onFlipCar,
  onPause,
}) => {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Draw crisp minimap synced to expanded 1,440m open-world city, Harbor Island & 14 traffic cars
  useEffect(() => {
    let raf = 0;
    const renderMap = () => {
      const canvas = mapCanvasRef.current;
      const data = minimapRef.current;
      if (canvas && data) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const size = 128;
          const worldSpan = 1440; // -720..+720 covering WORLD_PLAYABLE_RADIUS = 680 + outer rim
          const toPx = (wx: number) => ((wx + worldSpan / 2) / worldSpan) * size;
          const toLen = (len: number) => (len / worldSpan) * size;

          ctx.clearRect(0, 0, size, size);
          // Outer mountain rim border backdrop
          ctx.fillStyle = '#475569';
          ctx.fillRect(0, 0, size, size);
          // Inner playable terrain basin
          ctx.fillStyle = '#334155';
          ctx.fillRect(toPx(-640), toPx(-640), toLen(1280), toLen(1280));

          // Zones (water, hills, Central Park base layer)
          for (const r of minimapRects) {
            const rx = toPx(r.x - r.w / 2);
            const rz = toPx(r.z - r.d / 2);
            const rw = toLen(r.w);
            const rd = toLen(r.d);
            if (r.kind === 'water') ctx.fillStyle = '#0284c7';
            else if (r.kind === 'hill') ctx.fillStyle = '#4d7c0f';
            else if (r.kind === 'park') ctx.fillStyle = '#22c55e';
            else continue;
            ctx.fillRect(rx, rz, rw, rd);
          }

          // Road Network matching world.ts
          ctx.fillStyle = '#1e293b';
          const roadMid = toPx(0);
          // Central E-W Grand Highway (x: -636..636) & Central N-S Blvd (z: -636..112)
          ctx.fillRect(toPx(-636), roadMid - 1.5, toLen(1272), 3);
          ctx.fillRect(roadMid - 1.5, toPx(-636), 3, toLen(748));

          // E-W Highways: z = -540, -320, -120, 112
          ctx.fillRect(toPx(-584), toPx(-540) - 1, toLen(1168), 2);
          ctx.fillRect(toPx(-604), toPx(-320) - 1, toLen(1208), 2);
          ctx.fillRect(toPx(-604), toPx(-120) - 1, toLen(1208), 2);
          ctx.fillRect(toPx(-604), toPx(112) - 1, toLen(1208), 2);

          // Harbor Island E-W & N-S avenues
          ctx.fillRect(toPx(-445), toPx(285) - 1, toLen(890), 2);
          ctx.fillRect(toPx(-445), toPx(480) - 1, toLen(890), 2);
          ctx.fillRect(roadMid - 1.2, toPx(285), 2.4, toLen(297));
          ctx.fillRect(toPx(-240) - 1, toPx(285), 2, toLen(265));
          ctx.fillRect(toPx(240) - 1, toPx(285), 2, toLen(265));

          // Mainland N-S corridors: x = -540, -320, -120, 120, 320, 540
          for (const xRoad of [-120, 120]) {
            ctx.fillRect(toPx(xRoad) - 1, toPx(-604), 2, toLen(716));
          }
          for (const xRoad of [-540, -320, 320, 540]) {
            ctx.fillRect(toPx(xRoad) - 1, toPx(-540), 2, toLen(652));
          }

          // Grand Harbor Bridge & Solid / Enterable Buildings on top of roads
          for (const r of minimapRects) {
            if (r.kind === 'water' || r.kind === 'hill' || r.kind === 'park') continue;
            const rx = toPx(r.x - r.w / 2);
            const rz = toPx(r.z - r.d / 2);
            const rw = Math.max(2, toLen(r.w));
            const rd = Math.max(2, toLen(r.d));
            if (r.kind === 'mall') ctx.fillStyle = '#f43f5e';
            else if (r.kind === 'parking') ctx.fillStyle = '#3b82f6';
            else if (r.kind === 'bridge') ctx.fillStyle = '#cbd5e1';
            else ctx.fillStyle = '#94a3b8';
            ctx.fillRect(rx, rz, rw, rd);
          }

          // Pickups & Civilian Traffic
          for (const ent of data.entities) {
            const ex = toPx(ent.x);
            const ez = toPx(ent.z);
            ctx.beginPath();
            if (ent.type === 'pickup') {
              ctx.fillStyle = '#4ade80';
              ctx.arc(ex, ez, 2.0, 0, Math.PI * 2);
            } else {
              ctx.fillStyle = '#f8fafc';
              ctx.arc(ex, ez, 2.3, 0, Math.PI * 2);
            }
            ctx.fill();
          }

          // Player directional arrow
          const px = toPx(data.playerX);
          const pz = toPx(data.playerZ);
          ctx.save();
          ctx.translate(px, pz);
          ctx.rotate(-data.playerHeading + Math.PI);
          ctx.fillStyle = '#facc15';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(0, -5.5);
          ctx.lineTo(4, 4.5);
          ctx.lineTo(-4, 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(renderMap);
    };
    raf = requestAnimationFrame(renderMap);
    return () => cancelAnimationFrame(raf);
  }, [minimapRects, minimapRef]);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      {/* TOP BAR: Score Left | Smash Callout Center | Utility Buttons Right */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left Score, Combo & Zone */}
        <div className="flex flex-col gap-2">
          <div
            className="rounded-xl px-4 py-2.5 border-2 border-slate-900 shadow-[0_4px_0_rgba(15,23,42,0.85)]"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.84)' }}
          >
            <div className="flex items-baseline gap-3">
              <div>
                <div className="text-[10px] font-bold tracking-widest text-slate-300 uppercase">SCORE</div>
                <div className="text-2xl md:text-3xl font-black text-amber-300 tabular-nums leading-none">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              {hud.combo > 1 && (
                <div className="px-2 py-0.5 rounded bg-orange-500 text-slate-950 font-black text-sm tabular-nums">
                  x{hud.combo}
                </div>
              )}
            </div>

            {/* Combo decay bar */}
            {hud.combo > 0 && (
              <div className="mt-1.5 h-1.5 w-full bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-75"
                  style={{ width: `${Math.round(hud.comboTimerRatio * 100)}%` }}
                />
              </div>
            )}
          </div>

          {/* Current Zone / Inside Building Badge */}
          <div
            className="rounded-lg px-3 py-1 border border-slate-900 text-xs font-bold text-sky-200 inline-flex items-center gap-2 self-start"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.78)' }}
          >
            <span>{hud.insideBuilding ? `${hud.insideBuilding} 내부` : hud.zoneName}</span>
          </div>
        </div>

        {/* Top-Center Transient Smash Callout */}
        <div className="hidden md:flex flex-col items-center pt-1">
          {hud.lastSmashLabel && (
            <div
              className="px-4 py-1.5 rounded-lg border-2 border-slate-900 text-amber-300 font-black text-base tracking-wide shadow-[0_4px_0_rgba(15,23,42,0.85)]"
              style={{ backgroundColor: 'rgba(15, 23, 42, 0.88)' }}
            >
              {hud.lastSmashLabel}
            </div>
          )}
        </div>

        {/* Top-Right Compact Utility Icon Buttons */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label={`카메라 시점 변경 (${CAMERA_LABELS[hud.cameraPreset]})`}
            title="시점 변경 [C]"
            className="h-10 px-3 rounded-lg border-2 border-slate-900 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer hover:brightness-110"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-sky-300" strokeWidth="2">
              <path d="M3 7h4l2-3h6l2 3h4v12H3z" />
              <circle cx="12" cy="13" r="3.5" />
            </svg>
            <span>{CAMERA_LABELS[hud.cameraPreset]} [C]</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onFlipCar();
            }}
            aria-label="차량 복구 [R]"
            title="차량 복구 [R]"
            className="w-10 h-10 rounded-lg border-2 border-slate-900 text-white flex items-center justify-center cursor-pointer hover:brightness-110"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-amber-300" strokeWidth="2.2">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? '음소거 해제 [M]' : '음소거 [M]'}
            title="음소거 토글 [M]"
            className="w-10 h-10 rounded-lg border-2 border-slate-900 text-white flex items-center justify-center cursor-pointer hover:brightness-110"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
          >
            {muted ? (
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-rose-400" strokeWidth="2.2">
                <path d="M11 5L6 9H2v6h4l5 4z" />
                <path d="M22 9l-6 6M16 9l6 6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-emerald-300" strokeWidth="2.2">
                <path d="M11 5L6 9H2v6h4l5 4z" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path d="M18.5 5.5a9 9 0 0 1 0 13" />
              </svg>
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="일시정지 [P]"
            title="일시정지 [Esc / P]"
            className="w-10 h-10 rounded-lg border-2 border-slate-900 text-white flex items-center justify-center cursor-pointer hover:brightness-110"
            style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          </button>
        </div>
      </div>

      {/* BOTTOM BAR: Minimap Left | Speedometer, Chaos & Nitro Right */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left City Minimap */}
        <div
          className="rounded-xl p-1.5 border-2 border-slate-900 shadow-[0_4px_0_rgba(15,23,42,0.85)]"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
        >
          <canvas
            ref={mapCanvasRef}
            width={128}
            height={128}
            className="w-28 h-28 md:w-32 md:h-32 rounded-lg block"
          />
        </div>

        {/* Bottom-Right Speedometer, Smash Count & Nitro (No HP Limit!) */}
        <div
          className="rounded-xl px-4 py-3 border-2 border-slate-900 shadow-[0_4px_0_rgba(15,23,42,0.85)] min-w-[210px]"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.86)' }}
        >
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-[10px] font-bold tracking-widest text-slate-300">SPEED</span>
            <div className="flex items-baseline gap-1">
              <span
                ref={speedTextRef}
                className="text-3xl font-black text-white tabular-nums leading-none"
              >
                {hud.speedKmh}
              </span>
              <span className="text-xs font-bold text-amber-300">KM/H</span>
            </div>
          </div>

          {/* Smashed Objects Counter */}
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 mb-2 pb-1.5 border-b border-slate-700/80">
            <span>파괴 오브젝트</span>
            <span className="text-orange-400 font-black tabular-nums">
              {hud.propsSmashed.toLocaleString()}개
            </span>
          </div>

          {/* Nitro Boost Bar */}
          <div>
            <div className="flex justify-between text-[10px] font-bold text-slate-300 mb-0.5">
              <span>니트로 [Shift]</span>
              <span className="tabular-nums">{Math.round((hud.nitro / hud.maxNitro) * 100)}%</span>
            </div>
            <div className="h-2.5 w-full bg-slate-800 rounded-full overflow-hidden border border-slate-950">
              <div
                ref={nitroBarRef}
                className="h-full bg-sky-400 origin-left"
                style={{ transform: `scaleX(${Math.max(0, Math.min(1, hud.nitro / hud.maxNitro))})` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
