/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RaceEngine } from './game/RaceEngine';
import { CAR_PAINTS, CarPaintOption, HudSnapshot, TimeOfDay, TouchInputState } from './game/types';
import { RaceHud } from './components/RaceHud';

const INITIAL_HUD: HudSnapshot = {
  phase: 'menu',
  countdownValue: 3,
  speedKmh: 0,
  rpmRatio: 0,
  gear: 1,
  nitro: 100,
  isBoosting: false,
  isDrifting: false,
  lap: 1,
  totalLaps: 3,
  position: 4,
  totalRacers: 4,
  currentLapMs: 0,
  bestLapMs: null,
  totalRaceMs: 0,
  topSpeedKmh: 0,
  cameraMode: 'chase',
  wrongWay: false,
  racers: [],
  trackPathSvg: [],
  webglUnavailable: false,
  carModelLabel: 'Sculpted GT',
  carLoadError: null,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RaceEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [selectedPaint, setSelectedPaint] = useState<CarPaintOption>(CAR_PAINTS[0]);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('midnight');
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RaceEngine(container, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectPaint = useCallback((paint: CarPaintOption) => {
    setSelectedPaint(paint);
    engineRef.current?.setPlayerPaint(paint);
  }, []);

  const handleSelectTimeOfDay = useCallback((tod: TimeOfDay) => {
    setTimeOfDay(tod);
    engineRef.current?.applyTimeOfDay(tod);
  }, []);

  const handleImportCarGlb = useCallback((file: File) => {
    void engineRef.current?.loadCustomCar(file);
  }, []);

  const handleStartRace = useCallback(() => {
    engineRef.current?.startRace();
  }, []);

  const handleRestartRace = useCallback(() => {
    engineRef.current?.restartRace();
  }, []);

  const handleReturnToMenu = useCallback(() => {
    engineRef.current?.returnToMenu();
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.audio.setMuted(next);
      return next;
    });
  }, []);

  const handleTouchInput = useCallback((partial: Partial<TouchInputState>) => {
    engineRef.current?.setTouchInput(partial);
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#080a0f]">
      {/* Isolated WebGL canvas mount — sibling to React HUD */}
      <div ref={mountRef} className="fixed inset-0 h-full w-full" />

      <RaceHud
        hud={hud}
        selectedPaint={selectedPaint}
        timeOfDay={timeOfDay}
        muted={muted}
        onSelectPaint={handleSelectPaint}
        onSelectTimeOfDay={handleSelectTimeOfDay}
        onImportCarGlb={handleImportCarGlb}
        onStartRace={handleStartRace}
        onRestartRace={handleRestartRace}
        onReturnToMenu={handleReturnToMenu}
        onTogglePause={handleTogglePause}
        onCycleCamera={handleCycleCamera}
        onToggleMute={handleToggleMute}
        onTouchInput={handleTouchInput}
      />
    </main>
  );
}
