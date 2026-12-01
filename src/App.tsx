/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { RaceEngine } from './game/RaceEngine';
import { MultiplayerClient } from './game/multiplayerClient';
import {
  CAR_PAINTS,
  CarPaintOption,
  ConnectionStatus,
  GameMode,
  HudSnapshot,
  MultiplayerRoomState,
  TimeOfDay,
  TouchInputState,
} from './game/types';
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
  const mpClientRef = useRef<MultiplayerClient | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [selectedPaint, setSelectedPaint] = useState<CarPaintOption>(CAR_PAINTS[0]);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('midnight');
  const [muted, setMuted] = useState(false);

  const [gameMode, setGameMode] = useState<GameMode>('solo');
  const [driverName, setDriverName] = useState('Night Runner');
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [roomState, setRoomState] = useState<MultiplayerRoomState | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);

  const driverNameRef = useRef(driverName);
  driverNameRef.current = driverName;
  const paintRef = useRef(selectedPaint);
  paintRef.current = selectedPaint;
  const roomStateRef = useRef(roomState);
  roomStateRef.current = roomState;
  const selfIdRef = useRef(selfId);
  selfIdRef.current = selfId;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RaceEngine(container, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    const client = new MultiplayerClient({
      onStatusChange: (status) => {
        setConnectionStatus(status);
      },
      onRoomState: (room, id) => {
        setMpError(null);
        setRoomState(room);
        setSelfId(id);
        setTimeOfDay(room.timeOfDay);
        setGameMode('multiplayer');
        engine.syncMultiplayerRoom(room, id);
      },
      onRoomLeft: () => {
        setRoomState(null);
        setSelfId(null);
        engine.exitMultiplayer();
      },
      onRaceSnapshot: (packet) => {
        engine.applyRaceSnapshot(packet);
      },
      onRaceImpact: (impact) => {
        engine.applyRemoteImpact(impact);
      },
      onError: (msg) => {
        setMpError(msg);
      },
    });
    mpClientRef.current = client;
    engine.setMultiplayerClient(client);

    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode && /^[A-Za-z0-9]{4,8}$/.test(inviteCode.trim())) {
      setGameMode('multiplayer');
      client.joinRoom(inviteCode.trim().toUpperCase(), driverNameRef.current, paintRef.current.id);
    }

    return () => {
      client.dispose();
      mpClientRef.current = null;
      engine.setMultiplayerClient(null);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectPaint = useCallback((paint: CarPaintOption) => {
    setSelectedPaint(paint);
    engineRef.current?.setPlayerPaint(paint);
    if (roomStateRef.current?.phase === 'lobby') {
      mpClientRef.current?.updateProfile(driverNameRef.current, paint.id);
    }
  }, []);

  const handleSelectTimeOfDay = useCallback((tod: TimeOfDay) => {
    setTimeOfDay(tod);
    engineRef.current?.applyTimeOfDay(tod);
    const room = roomStateRef.current;
    if (room && room.phase === 'lobby' && room.hostId === selfIdRef.current) {
      mpClientRef.current?.updateRoomSettings({ timeOfDay: tod });
    }
  }, []);

  const handleImportCarGlb = useCallback((file: File) => {
    void engineRef.current?.loadCustomCar(file);
  }, []);

  const handleStartRace = useCallback(() => {
    if (roomStateRef.current) {
      mpClientRef.current?.startRace();
    } else {
      engineRef.current?.startRace();
    }
  }, []);

  const handleRestartRace = useCallback(() => {
    if (roomStateRef.current) {
      mpClientRef.current?.requestRematch();
    } else {
      engineRef.current?.restartRace();
    }
  }, []);

  const handleReturnToMenu = useCallback(() => {
    if (roomStateRef.current) {
      mpClientRef.current?.leaveRoom();
      setRoomState(null);
      setSelfId(null);
      engineRef.current?.exitMultiplayer();
    } else {
      engineRef.current?.returnToMenu();
    }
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

  const handleSwitchMode = useCallback((mode: GameMode) => {
    setMpError(null);
    if (mode === 'solo') {
      if (roomStateRef.current) {
        mpClientRef.current?.leaveRoom();
        setRoomState(null);
        setSelfId(null);
      }
      engineRef.current?.exitMultiplayer();
    }
    setGameMode(mode);
  }, []);

  const handleDriverNameChange = useCallback((name: string) => {
    setDriverName(name);
    if (roomStateRef.current?.phase === 'lobby') {
      mpClientRef.current?.updateProfile(name, paintRef.current.id);
    }
  }, []);

  const handleQuickMatch = useCallback(() => {
    setMpError(null);
    mpClientRef.current?.quickMatch(driverNameRef.current, paintRef.current.id, timeOfDay);
  }, [timeOfDay]);

  const handleCreateRoom = useCallback(
    (isPublic: boolean) => {
      setMpError(null);
      mpClientRef.current?.createRoom(driverNameRef.current, paintRef.current.id, isPublic, timeOfDay);
    },
    [timeOfDay]
  );

  const handleJoinRoom = useCallback((code: string) => {
    setMpError(null);
    mpClientRef.current?.joinRoom(code, driverNameRef.current, paintRef.current.id);
  }, []);

  const handleLeaveRoom = useCallback(() => {
    setMpError(null);
    mpClientRef.current?.leaveRoom();
    setRoomState(null);
    setSelfId(null);
    engineRef.current?.exitMultiplayer();
  }, []);

  const handleToggleReady = useCallback(() => {
    const room = roomStateRef.current;
    const id = selfIdRef.current;
    if (!room || !id) return;
    const me = room.players.find((p) => p.id === id);
    if (!me) return;
    mpClientRef.current?.updateProfile(driverNameRef.current, paintRef.current.id, !me.ready);
  }, []);

  const handleToggleFillAi = useCallback(() => {
    const room = roomStateRef.current;
    if (!room) return;
    mpClientRef.current?.updateRoomSettings({ fillWithAi: !room.fillWithAi });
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
        gameMode={gameMode}
        driverName={driverName}
        connectionStatus={connectionStatus}
        roomState={roomState}
        selfId={selfId}
        mpError={mpError}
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
        onSwitchMode={handleSwitchMode}
        onDriverNameChange={handleDriverNameChange}
        onQuickMatch={handleQuickMatch}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onToggleReady={handleToggleReady}
        onToggleFillAi={handleToggleFillAi}
      />
    </main>
  );
}
