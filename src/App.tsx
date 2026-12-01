import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import {DIAL_MAX_SPEED} from './components/DrivingInstruments';
import {IdleReturnNotice} from './components/IdleReturnNotice';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { soundEngine } from './game/audio';
import { mountCitySimulation, type EngineHandle } from './game/engine';
import { VEHICLE_SPECS } from './game/rules';
import type { BuildingRect, GameState, HudSnapshot, MinimapData } from './game/types';
import {useIdleReturn} from './hooks/useIdleReturn';

const INITIAL_HUD: HudSnapshot = {
  score: 0,
  bestScore: 0,
  combo: 0,
  comboTimerRatio: 0,
  propsSmashed: 0,
  speedKmh: 0,
  nitro: VEHICLE_SPECS.hatch.nitroCapacity,
  maxNitro: VEHICLE_SPECS.hatch.nitroCapacity,
  zoneName: '다운타운 중앙대로 (Downtown Blvd)',
  insideBuilding: null,
  cameraPreset: 'chase',
  elapsedSeconds: 0,
  lastSmashLabel: null,
  selectedVehicle: 'hatch',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<EngineHandle | null>(null);
  const minimapDataRef = useRef<MinimapData | null>(null);
  const speedTextRef = useRef<HTMLSpanElement | null>(null);
  const instrumentsRef = useRef<HTMLDivElement | null>(null);
  const raceFadeRef=useRef<HTMLDivElement|null>(null);

  const [gameState, setGameState] = useState<GameState>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'playing' : 'title';
  });
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [minimapRects, setMinimapRects] = useState<BuildingRect[]>([]);
  const [muted, setMuted] = useState<boolean>(false);
  const [demolitionMode,setDemolitionMode]=useState(false);

  // Mount Three.js + Cannon-es simulation once in isolated container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const handle = mountCitySimulation(
      mountEl,
      {
        onStateChange: (next) => {
          setGameState(next);
        },
        onDemolitionModeChange:setDemolitionMode,
        onRaceFade:opacity=>{if(raceFadeRef.current)raceFadeRef.current.style.opacity=String(opacity);},
        onHudUpdate: (snap) => {
          setHud(snap);
        },
        onFastTick: (speedKmh, nitroRatio, minimap) => {
          minimapDataRef.current = minimap;
          if (speedTextRef.current) {
            speedTextRef.current.textContent = String(speedKmh);
          }
          if (instrumentsRef.current) {
            const ratio=Math.max(0,Math.min(1,speedKmh/DIAL_MAX_SPEED));
            instrumentsRef.current.style.setProperty('--speed-ratio',String(ratio));
            instrumentsRef.current.style.setProperty('--needle-angle',`${-120+240*ratio}deg`);
            instrumentsRef.current.style.setProperty('--nitro-ratio',String(Math.max(0,Math.min(1,nitroRatio))));
          }
        },
      },
      'hatch',
      autostart,
    );

    engineRef.current = handle;
    setMinimapRects(handle.getMinimapRects());

    return () => {
      handle.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback((initialKey?: string) => {
    engineRef.current?.startGame(initialKey ? [initialKey] : []);
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  }, []);
  const handleIdleReturn=useCallback(()=>{engineRef.current?.returnToTitle();},[]);
  const idleCountdown=useIdleReturn(gameState!=='title',handleIdleReturn);

  // Global keyboard shortcuts for Title Enter/Space and M mute toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable="true"]'))return;
      if (e.repeat) return;
      if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (gameState === 'title' && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter'].includes(e.code)) {
        if(e.code==='Enter'&&e.target instanceof Element&&e.target.closest('button'))return;
        e.preventDefault();
        handleStart(e.code);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gameState, handleStart, handleToggleMute]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#182230]">
      {/* Isolated WebGL canvas container (never re-rendered by HUD state) */}
      <div
        ref={canvasMountRef}
        data-testid="game-canvas-container"
        className="absolute inset-0 w-full h-full"
      />

      <AnimatePresence>{gameState === 'title' && <TitleScreen key="title" demolitionMode={demolitionMode} onToggleDemolition={()=>engineRef.current?.setDemolitionMode(!demolitionMode)} />}</AnimatePresence>

      {gameState === 'playing' && (
        <GameHud
          hud={hud}
          muted={muted}
          minimapRects={minimapRects}
          minimapRef={minimapDataRef}
          speedTextRef={speedTextRef}
          instrumentsRef={instrumentsRef}
          onToggleMute={handleToggleMute}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onFlipCar={() => engineRef.current?.flipCar()}
          onPause={() => engineRef.current?.pauseGame()}
          onSaveRaceRecord={name=>{engineRef.current?.saveTimeAttackRecord(name);}}
          onSaveDestructionRecord={name=>{engineRef.current?.saveDestructionRecord(name);}}
        />
      )}

      {gameState === 'paused' && (
        <StatusModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onReturnToTitle={() => engineRef.current?.returnToTitle()}
        />
      )}
      <div ref={raceFadeRef} data-testid="race-fade" aria-hidden="true" hidden={gameState!=='playing'} className="pointer-events-none fixed inset-0 z-[80] bg-black opacity-0" />
      {gameState!=='title'&&idleCountdown!==null&&<IdleReturnNotice seconds={idleCountdown}/>}
    </main>
  );
}
