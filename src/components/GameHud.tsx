import { CITY_SCALE } from '../game/scale-config';
import React, { useEffect, useRef } from 'react';
import { STREETS, sampleStreet } from '../game/city-plan';
import type { BuildingRect, HudSnapshot, MinimapData } from '../game/types';
import {TimeAttackHud} from './TimeAttackHud';
import {DrivingInstruments} from './DrivingInstruments';
import {DestructionMissionHud} from './DestructionMissionHud';

const MINIMAP_STREETS=STREETS.map(street=>({width:street.width*CITY_SCALE,samples:sampleStreet(street,12).map(p=>({...p,x:p.x*CITY_SCALE,z:p.z*CITY_SCALE}))}));

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  minimapRects: BuildingRect[];
  minimapRef: React.MutableRefObject<MinimapData | null>;
  speedTextRef: React.RefObject<HTMLSpanElement | null>;
  instrumentsRef: React.RefObject<HTMLDivElement | null>;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onFlipCar: () => void;
  onPause: () => void;
  onSaveRaceRecord:(name:string)=>void;
  onSaveDestructionRecord:(name:string)=>void;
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
  instrumentsRef,
  onToggleMute,
  onCycleCamera,
  onFlipCar,
  onPause,
  onSaveRaceRecord,
  onSaveDestructionRecord,
}) => {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Cache the large city layer; only moving markers redraw at 30 Hz.
  useEffect(() => {
    const canvas=mapCanvasRef.current;if(!canvas)return;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const background=document.createElement('canvas'),back=background.getContext('2d');if(!back)return;
    const mapContext=ctx;
    const size=512,worldSpan=1440*CITY_SCALE;
    const toPx=(world:number)=>((world+worldSpan/2)/worldSpan)*size;
    const toLen=(length:number)=>(length/worldSpan)*size;
    let raf=0,lastPaint=-Infinity,mapRevision=-1;
    const resizeMap=()=>{
      const side=Math.max(1,canvas.getBoundingClientRect().width),pixels=Math.round(side*Math.min(2,window.devicePixelRatio||1));
      canvas.width=canvas.height=background.width=background.height=pixels;
      mapContext.setTransform(pixels/size,0,0,pixels/size,0,0);
      back.setTransform(pixels/size,0,0,pixels/size,0,0);
      const ctx=back;
          // Outer mountain rim border backdrop
          ctx.fillStyle = '#475569';
          ctx.fillRect(0, 0, size, size);
          // Inner playable terrain basin
          ctx.fillStyle = '#334155';
          ctx.fillRect(toPx(-640*CITY_SCALE), toPx(-640*CITY_SCALE), toLen(1280*CITY_SCALE), toLen(1280*CITY_SCALE));

          // Zones (water, hills, Central Park base layer)
          for (const r of minimapRects) {
            if(r.disabled)continue;
            const rx = toPx(r.x - r.w / 2);
            const rz = toPx(r.z - r.d / 2);
            const rw = toLen(r.w);
            const rd = toLen(r.d);
            if (r.kind === 'water') ctx.fillStyle = '#5d8aab';
            else if (r.kind === 'hill') ctx.fillStyle = '#4d7c0f';
            else if (r.kind === 'park') ctx.fillStyle = '#6f967a';
            else continue;
            ctx.fillRect(rx, rz, rw, rd);
          }

          // Draw the same curved network used by the driving world.
          ctx.strokeStyle = '#1d2e3c'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (const street of MINIMAP_STREETS) {
            const samples = street.samples;
            ctx.lineWidth = Math.max(1.1, toLen(street.width));
            ctx.beginPath();
            samples.forEach((point, index) => { if (!index) ctx.moveTo(toPx(point.x), toPx(point.z)); else ctx.lineTo(toPx(point.x), toPx(point.z)); });
            ctx.stroke();
          }

          // Grand Harbor Bridge & Solid / Enterable Buildings on top of roads
          for (const r of minimapRects) {
            if(r.disabled)continue;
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


    };
    resizeMap();const observer=new ResizeObserver(resizeMap);observer.observe(canvas);
    const renderMap=(now:number)=>{
      raf=requestAnimationFrame(renderMap);
      if(now-lastPaint<1000/30)return;lastPaint=now;
      const data=minimapRef.current;if(!data)return;
      if((data.mapRevision??0)!==mapRevision){mapRevision=data.mapRevision??0;resizeMap();}
      ctx.clearRect(0,0,size,size);ctx.drawImage(background,0,0,size,size);
      const race=data.timeAttack;
      if(race){
        if(race.active){
          ctx.save();ctx.strokeStyle='rgba(120,231,219,.85)';ctx.lineWidth=2.5;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
          race.route.forEach((p,i)=>{if(i===0)ctx.moveTo(toPx(p.x),toPx(p.z));else ctx.lineTo(toPx(p.x),toPx(p.z));});ctx.stroke();ctx.restore();
        }
        const marker=race.active?race.next:{...race.start,index:0,finish:false};
        if(marker){const mx=toPx(marker.x),mz=toPx(marker.z);ctx.beginPath();ctx.fillStyle=marker.finish?'#e8ca82':'#91e4d6';ctx.arc(mx,mz,8,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#193844';ctx.lineWidth=1.5;ctx.stroke();ctx.fillStyle='#152d37';ctx.font='bold 13px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(marker.finish?'F':marker.index?String(marker.index):'S',mx,mz+.5);}
      }
      if(data.destructionMission){const p=data.destructionMission.start,x=toPx(p.x),y=toPx(p.z);ctx.beginPath();ctx.arc(x,y,8,0,Math.PI*2);ctx.fillStyle='#efbd76';ctx.fill();ctx.strokeStyle='#193844';ctx.lineWidth=1.5;ctx.stroke();ctx.fillStyle='#193844';ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('D',x,y+.5);}
          // Pickups & Civilian Traffic
          for (const ent of data.entities) {
            const ex = toPx(ent.x);
            const ez = toPx(ent.z);
            ctx.beginPath();
            if (ent.type === 'pickup') {
              ctx.fillStyle = '#4ade80';
              ctx.arc(ex, ez, 4.0, 0, Math.PI * 2);
            } else {
              ctx.fillStyle = '#f8fafc';
              ctx.arc(ex, ez, 4.5, 0, Math.PI * 2);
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
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(0, -10);
          ctx.lineTo(7, 8);
          ctx.lineTo(-7, 8);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();
    };
    raf=requestAnimationFrame(renderMap);
    return ()=>{cancelAnimationFrame(raf);observer.disconnect();};
  },[minimapRects,minimapRef]);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      <TimeAttackHud race={hud.timeAttack} onSaveRecord={onSaveRaceRecord}/>
      <DestructionMissionHud mission={hud.destructionMission} onSaveRecord={onSaveDestructionRecord}/>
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

            <div className="mt-1 text-[10px] font-bold text-slate-300">파괴 <span className="ml-1 tabular-nums text-orange-300">{hud.propsSmashed.toLocaleString()}</span></div>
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
          {hud.lastSmashLabel && (!hud.timeAttack||hud.timeAttack.phase==='idle') && (!hud.destructionMission||hud.destructionMission.phase==='idle') && (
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

      {/* Minimap stays left; the transparent instruments sit at the screen centre. */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-Left City Minimap */}
        <div
          className="city-minimap rounded-xl p-1.5 border-2 border-slate-900 shadow-[0_4px_0_rgba(15,23,42,0.85)]"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.85)' }}
        >
          <canvas
            ref={mapCanvasRef}
            width={512}
            height={512}
            aria-label="도시 미니맵"
            role="img"
            className="rounded-lg block aspect-square"
            style={{width:'min(409.6px, calc(40vw - 33.6px), calc(80dvh - 152px))',height:'auto'}}
          />
        </div>

      </div>
      <DrivingInstruments speed={hud.speedKmh} nitroRatio={hud.nitro/hud.maxNitro} instrumentsRef={instrumentsRef} speedTextRef={speedTextRef}/>
    </div>
  );
};
