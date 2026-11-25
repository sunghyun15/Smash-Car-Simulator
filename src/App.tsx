import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { soundEngine } from './game/audio';
import { mountCitySimulation, type EngineHandle } from './game/engine';
import { VEHICLE_SPECS } from './game/rules';
import type { BuildingRect, GameState, HudSnapshot, MinimapData, VehicleId } from './game/types';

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
  const nitroBarRef = useRef<HTMLDivElement | null>(null);

  const [gameState, setGameState] = useState<GameState>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'playing' : 'title';
  });
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleId>('hatch');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [minimapRects, setMinimapRects] = useState<BuildingRect[]>([]);
  const [muted, setMuted] = useState<boolean>(false);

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
        onHudUpdate: (snap) => {
          setHud(snap);
        },
        onFastTick: (speedKmh, nitroRatio, minimap) => {
          minimapDataRef.current = minimap;
          if (speedTextRef.current) {
            speedTextRef.current.textContent = String(speedKmh);
          }
          if (nitroBarRef.current) {
            nitroBarRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, nitroRatio))})`;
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

  const handleStart = useCallback(() => {
    engineRef.current?.startGame();
  }, []);

  const handleSelectVehicle = useCallback((id: VehicleId) => {
    setSelectedVehicle(id);
    engineRef.current?.selectVehicle(id);
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = soundEngine.toggleMute();
    setMuted(next);
  }, []);

  // Global keyboard shortcuts for Title Enter/Space and M mute toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'KeyM') {
        handleToggleMute();
      } else if (gameState === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStart();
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

      {gameState === 'title' && (
        <TitleScreen
          selectedVehicle={selectedVehicle}
          bestScore={hud.bestScore}
          onSelectVehicle={handleSelectVehicle}
          onStart={handleStart}
        />
      )}

      {gameState === 'playing' && (
        <GameHud
          hud={hud}
          muted={muted}
          minimapRects={minimapRects}
          minimapRef={minimapDataRef}
          speedTextRef={speedTextRef}
          nitroBarRef={nitroBarRef}
          onToggleMute={handleToggleMute}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onFlipCar={() => engineRef.current?.flipCar()}
          onPause={() => engineRef.current?.pauseGame()}
        />
      )}

      {gameState === 'paused' && (
        <StatusModal
          hud={hud}
          selectedVehicle={selectedVehicle}
          onSelectVehicle={handleSelectVehicle}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onReturnToTitle={() => engineRef.current?.returnToTitle()}
        />
      )}
    </main>
  );
}
