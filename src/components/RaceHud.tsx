import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Pause,
  Play,
  RotateCcw,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Zap,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Crown,
} from 'lucide-react';
import {
  CAR_PAINTS,
  CarPaintOption,
  ConnectionStatus,
  GameMode,
  HudSnapshot,
  MultiplayerRoomState,
  TimeOfDay,
  TouchInputState,
} from '../game/types';

interface RaceHudProps {
  hud: HudSnapshot;
  selectedPaint: CarPaintOption;
  timeOfDay: TimeOfDay;
  muted: boolean;
  gameMode: GameMode;
  driverName: string;
  connectionStatus: ConnectionStatus;
  roomState: MultiplayerRoomState | null;
  selfId: string | null;
  mpError: string | null;
  onSelectPaint: (paint: CarPaintOption) => void;
  onSelectTimeOfDay: (tod: TimeOfDay) => void;
  onImportCarGlb: (file: File) => void;
  onStartRace: () => void;
  onRestartRace: () => void;
  onReturnToMenu: () => void;
  onTogglePause: () => void;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onTouchInput: (partial: Partial<TouchInputState>) => void;
  onSwitchMode: (mode: GameMode) => void;
  onDriverNameChange: (name: string) => void;
  onQuickMatch: () => void;
  onCreateRoom: (isPublic: boolean) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleReady: () => void;
  onToggleFillAi: () => void;
}

function formatMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function ordinalSuffix(pos: number): string {
  if (pos === 1) return 'ST';
  if (pos === 2) return 'ND';
  if (pos === 3) return 'RD';
  return 'TH';
}

export const RaceHud: React.FC<RaceHudProps> = ({
  hud,
  selectedPaint,
  timeOfDay,
  muted,
  gameMode,
  driverName,
  connectionStatus,
  roomState,
  selfId,
  mpError,
  onSelectPaint,
  onSelectTimeOfDay,
  onImportCarGlb,
  onStartRace,
  onRestartRace,
  onReturnToMenu,
  onTogglePause,
  onCycleCamera,
  onToggleMute,
  onTouchInput,
  onSwitchMode,
  onDriverNameChange,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleReady,
  onToggleFillAi,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);

  const isInRoom = Boolean(roomState);
  const isHost = Boolean(roomState && selfId && roomState.hostId === selfId);
  const meInRoom = roomState?.players.find((p) => p.id === selfId) ?? null;

  const minimapPath = useMemo(() => {
    if (hud.trackPathSvg.length === 0) return '';
    return (
      hud.trackPathSvg
        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
        .join(' ') + ' Z'
    );
  }, [hud.trackPathSvg]);

  const racerMinimapDots = useMemo(() => {
    if (hud.trackPathSvg.length === 0) return [];
    const len = hud.trackPathSvg.length;
    return hud.racers.map((r) => {
      const idx = Math.floor(((r.trackT % 1 + 1) % 1) * len) % len;
      const pt = hud.trackPathSvg[idx];
      return {
        id: r.id,
        x: pt?.x ?? 70,
        y: pt?.y ?? 70,
        color: r.color,
        isPlayer: r.isPlayer,
      };
    });
  }, [hud.racers, hud.trackPathSvg]);

  const handleCopyInvite = async () => {
    if (!roomState) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomState.code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  if (hud.webglUnavailable) {
    return (
      <div className="fixed inset-0 z-20 flex items-center justify-center bg-[#080a0f] p-6">
        <div className="max-w-md rounded-xl border border-white/10 bg-[#0d111a] p-6 text-center">
          <h1 className="font-display text-2xl font-bold text-white">Tokyo Drift</h1>
          <p className="mt-2 text-sm text-slate-300">
            WebGL 3D rendering is unavailable in this browser environment. Please enable hardware acceleration or use a WebGL2-capable browser.
          </p>
        </div>
      </div>
    );
  }

  const rpmSegments = 16;
  const activeRpmSegments = Math.round(hud.rpmRatio * rpmSegments);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-6">
      {/* TOP BAR */}
      <div className="flex items-start justify-between gap-4">
        {hud.phase === 'menu' ? (
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-[#0a0d14]/86 px-4 py-3">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                Tokyo Drift
              </h1>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-300">
                <span>3 Laps</span>
                <span aria-hidden="true">·</span>
                <span>4 Racers</span>
                <span aria-hidden="true">·</span>
                <span>Tokyo Alley Night Circuit</span>
              </div>
            </div>

            <div className="h-8 w-px bg-white/10 hidden sm:block" />

            <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
              <button
                type="button"
                onClick={() => onSwitchMode('solo')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  gameMode === 'solo' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                Solo Race
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('multiplayer')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  gameMode === 'multiplayer' ? 'bg-cyan-400 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Multiplayer
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-stretch gap-3">
            <div className="rounded-xl border border-white/12 bg-[#0a0d14]/84 px-4 py-2.5">
              <div className="flex items-baseline gap-4">
                <div>
                  <div className="text-[11px] font-medium text-slate-400">Position</div>
                  <div className="font-display text-2xl font-bold leading-none text-amber-400 tabular-nums">
                    {hud.position}
                    <span className="ml-0.5 text-xs font-semibold text-slate-300">
                      {ordinalSuffix(hud.position)}
                    </span>
                    <span className="ml-1 text-sm font-medium text-slate-400">
                      /{hud.totalRacers}
                    </span>
                  </div>
                </div>
                <div className="h-8 w-px bg-white/10" />
                <div>
                  <div className="text-[11px] font-medium text-slate-400">Lap</div>
                  <div className="font-display text-2xl font-bold leading-none text-white tabular-nums">
                    {hud.lap}
                    <span className="ml-1 text-sm font-medium text-slate-400">
                      /{hud.totalLaps}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="hidden sm:block rounded-xl border border-white/12 bg-[#0a0d14]/84 px-4 py-2.5">
              <div className="flex items-center gap-4">
                <div>
                  <div className="text-[11px] font-medium text-slate-400">Current Lap</div>
                  <div className="font-mono-num text-base font-bold text-white">
                    {formatMs(hud.currentLapMs)}
                  </div>
                </div>
                <div className="h-7 w-px bg-white/10" />
                <div>
                  <div className="text-[11px] font-medium text-slate-400">Best Lap</div>
                  <div className="font-mono-num text-base font-bold text-cyan-400">
                    {formatMs(hud.bestLapMs)}
                  </div>
                </div>
                {roomState && (
                  <>
                    <div className="h-7 w-px bg-white/10" />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">Room</div>
                      <div className="font-mono-num text-sm font-bold text-amber-400">
                        {roomState.code}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Top-Right: Minimap (in race) & Utility Controls */}
        <div className="pointer-events-auto flex items-start gap-2.5">
          {hud.phase !== 'menu' && minimapPath && (
            <div className="hidden sm:flex items-center justify-center rounded-xl border border-white/12 bg-[#0a0d14]/84 p-2">
              <svg width="116" height="116" viewBox="0 0 140 140" aria-label="Track map">
                <path
                  d={minimapPath}
                  fill="none"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="6"
                  strokeLinejoin="round"
                />
                <path
                  d={minimapPath}
                  fill="none"
                  stroke="rgba(34,211,238,0.65)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
                {racerMinimapDots.map((dot) => (
                  <circle
                    key={dot.id}
                    cx={dot.x}
                    cy={dot.y}
                    r={dot.isPlayer ? 5.2 : 3.6}
                    fill={dot.color}
                    stroke={dot.isPlayer ? '#FFFFFF' : '#0a0d14'}
                    strokeWidth={dot.isPlayer ? 1.8 : 1.2}
                  />
                ))}
              </svg>
            </div>
          )}

          <div className="flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#0a0d14]/84 p-1.5">
            {hud.phase !== 'menu' && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCycleCamera();
                }}
                title="Switch Camera (C)"
                className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Camera className="h-4 w-4 text-cyan-400" />
                <span className="hidden md:inline capitalize">{hud.cameraMode}</span>
              </button>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleMute();
              }}
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/10 cursor-pointer"
            >
              {muted ? <VolumeX className="h-4 w-4 text-slate-400" /> : <Volume2 className="h-4 w-4 text-white" />}
            </button>
            {(hud.phase === 'racing' || hud.phase === 'paused') && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTogglePause();
                }}
                title={hud.phase === 'paused' ? 'Resume (Esc)' : 'Pause (Esc)'}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/10 cursor-pointer"
              >
                {hud.phase === 'paused' ? <Play className="h-4 w-4 text-amber-400" /> : <Pause className="h-4 w-4" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* CENTER OVERLAYS */}
      <div className="flex flex-1 items-center justify-center">
        {hud.phase === 'menu' && gameMode === 'multiplayer' && (
          <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0d14]/92 p-5 shadow-2xl">
            {!isInRoom ? (
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-bold text-white">Multiplayer Lobby</h2>
                  <span className="text-xs text-cyan-400 font-medium">Up to 4 Players</span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Race live against friends or match with online drivers through the Tokyo alleys.
                </p>

                <div className="mt-4">
                  <label className="block text-[11px] font-medium text-slate-300 mb-1.5">
                    Driver Handle
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    value={driverName}
                    onChange={(e) => onDriverNameChange(e.target.value)}
                    placeholder="Night Runner"
                    className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-cyan-400"
                  />
                </div>

                {mpError && (
                  <div className="mt-3 rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200">
                    {mpError}
                  </div>
                )}

                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={connectionStatus === 'connecting'}
                    onClick={onQuickMatch}
                    className="flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-60 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Quick Race
                  </button>
                  <button
                    type="button"
                    disabled={connectionStatus === 'connecting'}
                    onClick={() => onCreateRoom(false)}
                    className="flex h-10 items-center justify-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-4 text-xs font-semibold text-cyan-300 transition-colors hover:bg-cyan-500/25 disabled:opacity-60 cursor-pointer"
                  >
                    Create Private Room
                  </button>
                </div>

                <form
                  className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (joinCode.trim().length >= 4) {
                      onJoinRoom(joinCode.trim().toUpperCase());
                    }
                  }}
                >
                  <input
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ROOM CODE"
                    className="font-mono-num flex-1 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold tracking-wider text-white placeholder-slate-500 outline-none focus:border-cyan-400 uppercase"
                  />
                  <button
                    type="submit"
                    disabled={joinCode.trim().length < 4 || connectionStatus === 'connecting'}
                    className="h-9 rounded-lg border border-white/15 bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-40 cursor-pointer"
                  >
                    Join Room
                  </button>
                </form>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-medium text-slate-400">Room Code</div>
                    <div className="font-mono-num text-xl font-bold tracking-widest text-amber-400">
                      {roomState?.code}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="flex h-9 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 cursor-pointer"
                    >
                      {copiedInvite ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-cyan-400" />
                          <span>Invite Link</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={onLeaveRoom}
                      title="Leave Room"
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-slate-300 transition-colors hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-1.5">
                  {[0, 1, 2, 3].map((slot) => {
                    const p = roomState?.players.find((pl) => pl.slotIndex === slot);
                    if (!p) {
                      return (
                        <div
                          key={slot}
                          className="flex items-center justify-between rounded-lg border border-dashed border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-500"
                        >
                          <span>Grid Slot {slot + 1}</span>
                          <span>{roomState?.fillWithAi ? 'AI Rival' : 'Open Slot'}</span>
                        </div>
                      );
                    }
                    const paintHex = CAR_PAINTS.find((c) => c.id === p.paintId)?.hex ?? '#F59E0B';
                    const isSelf = p.id === selfId;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs ${
                          isSelf
                            ? 'border border-cyan-400/35 bg-cyan-500/10 text-white'
                            : 'border border-white/10 bg-white/5 text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-3 w-3 rounded-sm shrink-0"
                            style={{ backgroundColor: paintHex }}
                          />
                          <span className="font-semibold truncate">
                            {p.name}
                            {isSelf ? ' (You)' : ''}
                          </span>
                          {p.isHost && <Crown className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            p.ready || p.isHost ? 'text-emerald-400' : 'text-slate-400'
                          }`}
                        >
                          {p.isHost ? 'Host' : p.ready ? 'Ready' : 'Waiting'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {isHost ? (
                  <div className="mt-4 space-y-2.5">
                    <label className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200 cursor-pointer">
                      <span>Fill empty slots with AI racers</span>
                      <input
                        type="checkbox"
                        checked={Boolean(roomState?.fillWithAi)}
                        onChange={onToggleFillAi}
                        className="h-4 w-4 accent-cyan-400 cursor-pointer"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={onStartRace}
                      className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 cursor-pointer"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      Start Multiplayer Race
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={onToggleReady}
                      className={`flex h-10 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors cursor-pointer ${
                        meInRoom?.ready
                          ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      {meInRoom?.ready ? 'Ready ✓' : 'Mark Ready'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {hud.phase === 'countdown' && (
          <div className="rounded-2xl border border-white/12 bg-[#0a0d14]/84 px-10 py-5 text-center">
            <div className="font-display text-6xl font-bold tracking-tight text-amber-400 tabular-nums">
              {hud.countdownValue > 0 ? hud.countdownValue : 'GO'}
            </div>
            <div className="mt-1 text-xs font-medium text-slate-300">
              {hud.countdownValue > 0 ? 'Hold W or Up to rev engine' : 'Race Started'}
            </div>
          </div>
        )}

        {hud.phase === 'racing' && hud.wrongWay && (
          <div className="rounded-xl border border-red-500/50 bg-red-950/85 px-6 py-3 text-center">
            <div className="font-display text-xl font-bold text-red-400">Wrong Way</div>
            <div className="text-xs text-red-200">Turn around or press R to reset</div>
          </div>
        )}

        {hud.phase === 'paused' && (
          <div className="pointer-events-auto w-full max-w-sm rounded-2xl border border-white/15 bg-[#0a0d14]/92 p-6 text-center">
            <h2 className="font-display text-2xl font-bold text-white">
              {isInRoom ? 'Race In Progress' : 'Race Paused'}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Lap {hud.lap} of {hud.totalLaps} · Position {hud.position}/{hud.totalRacers}
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onTogglePause}
                className="flex h-11 items-center justify-center gap-2 rounded-lg bg-amber-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 cursor-pointer"
              >
                <Play className="h-4 w-4" />
                Resume Driving
              </button>
              {!isInRoom && (
                <button
                  type="button"
                  onClick={onRestartRace}
                  className="flex h-10 items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/5 px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Restart Race
                </button>
              )}
              <button
                type="button"
                onClick={onReturnToMenu}
                className="flex h-10 items-center justify-center rounded-lg px-4 text-sm font-medium text-slate-400 transition-colors hover:text-white cursor-pointer"
              >
                {isInRoom ? 'Leave Multiplayer Room' : 'Back to Starting Grid'}
              </button>
            </div>
          </div>
        )}

        {hud.phase === 'finished' && (
          <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-white/15 bg-[#0a0d14]/92 p-6">
            <div className="text-center">
              <div className="text-xs font-medium text-amber-400">Checkered Flag</div>
              <h2 className="mt-1 font-display text-3xl font-bold text-white">
                Finished {hud.position}
                {ordinalSuffix(hud.position).toLowerCase()} Place
              </h2>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2 border-y border-white/10 py-3.5 text-center">
              <div>
                <div className="text-[11px] text-slate-400">Total Time</div>
                <div className="mt-0.5 font-mono-num text-sm font-bold text-white">
                  {formatMs(hud.totalRaceMs)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Best Lap</div>
                <div className="mt-0.5 font-mono-num text-sm font-bold text-cyan-400">
                  {formatMs(hud.bestLapMs)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Top Speed</div>
                <div className="mt-0.5 font-mono-num text-sm font-bold text-amber-400">
                  {hud.topSpeedKmh} km/h
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              {hud.racers.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-xs ${
                    r.isPlayer ? 'bg-amber-500/15 text-white border border-amber-500/30' : 'bg-white/5 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono-num w-4 font-bold text-slate-400">{r.position}.</span>
                    <span
                      className="h-2.5 w-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="font-medium">{r.name}</span>
                  </div>
                  <span className="font-mono-num text-slate-300">
                    {r.finished ? formatMs(r.finishTimeMs) : `Lap ${r.lap}`}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center gap-2.5">
              {(!isInRoom || isHost) && (
                <button
                  type="button"
                  onClick={onRestartRace}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-4 w-4" />
                  {isInRoom ? 'Return to Room Lobby' : 'Race Again'}
                </button>
              )}
              <button
                type="button"
                onClick={onReturnToMenu}
                className="flex h-11 items-center justify-center rounded-lg border border-white/12 bg-white/5 px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-white/10 cursor-pointer whitespace-nowrap"
              >
                {isInRoom ? 'Leave Room' : 'Garage Grid'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* BOTTOM DOCK / TELEMETRY */}
      {hud.phase === 'menu' ? (
        <div className="pointer-events-auto mx-auto w-full max-w-4xl rounded-2xl border border-white/12 bg-[#0a0d14]/88 p-3.5 sm:px-5 sm:py-4">
          {hud.carLoadError && (
            <div className="mb-2 text-center text-xs text-red-400">{hud.carLoadError}</div>
          )}
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            {/* Paint Selector */}
            <div className="flex items-center gap-3">
              <span className="text-xs font-medium text-slate-300 whitespace-nowrap">Finish</span>
              <div className="flex items-center gap-2">
                {CAR_PAINTS.map((paint) => {
                  const active = paint.id === selectedPaint.id;
                  return (
                    <button
                      key={paint.id}
                      type="button"
                      onClick={() => onSelectPaint(paint)}
                      title={paint.name}
                      aria-label={paint.name}
                      className={`h-7 w-7 rounded-md transition-transform cursor-pointer ${
                        active ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0a0d14] scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: paint.hex }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Atmosphere Selector */}
            <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
              {(
                [
                  { id: 'midnight', label: 'Cyber Midnight' },
                  { id: 'rain', label: 'Neon Rain' },
                  { id: 'dusk', label: 'Synth Dusk' },
                ] as { id: TimeOfDay; label: string }[]
              ).map((opt) => {
                const active = timeOfDay === opt.id;
                const lockedByHost = isInRoom && !isHost;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={lockedByHost}
                    onClick={() => onSelectTimeOfDay(opt.id)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      lockedByHost ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                    } ${active ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'}`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Custom .glb Upload + Primary Start Action */}
            <div className="flex items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".glb,.gltf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportCarGlb(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title={`Active model: ${hud.carModelLabel}`}
                className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-cyan-400" />
                <span>Import .glb</span>
              </button>

              {gameMode === 'solo' && (
                <button
                  type="button"
                  onClick={onStartRace}
                  className="flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-500 px-6 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Start Race
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-end justify-between gap-4">
          <div className="pointer-events-auto flex items-center gap-2 md:hidden">
            <button
              type="button"
              onPointerDown={() => onTouchInput({ left: true })}
              onPointerUp={() => onTouchInput({ left: false })}
              onPointerLeave={() => onTouchInput({ left: false })}
              aria-label="Steer Left"
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-[#0a0d14]/84 text-white active:bg-white/20"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchInput({ right: true })}
              onPointerUp={() => onTouchInput({ right: false })}
              onPointerLeave={() => onTouchInput({ right: false })}
              aria-label="Steer Right"
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/15 bg-[#0a0d14]/84 text-white active:bg-white/20"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </div>

          <div className="hidden md:flex items-center gap-3 rounded-xl border border-white/10 bg-[#0a0d14]/76 px-3.5 py-2 text-xs text-slate-300">
            <span>WASD / Arrows Drive</span>
            <span aria-hidden="true">·</span>
            <span>Space Nitro</span>
            <span aria-hidden="true">·</span>
            <span>C Camera</span>
            <span aria-hidden="true">·</span>
            <span>R Reset</span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2 md:hidden">
            <button
              type="button"
              onPointerDown={() => onTouchInput({ boost: true, throttle: true })}
              onPointerUp={() => onTouchInput({ boost: false, throttle: false })}
              onPointerLeave={() => onTouchInput({ boost: false, throttle: false })}
              aria-label="Nitro Boost"
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-cyan-400/40 bg-cyan-500/20 text-cyan-300 active:bg-cyan-500/40"
            >
              <Zap className="h-5 w-5" />
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchInput({ brake: true })}
              onPointerUp={() => onTouchInput({ brake: false })}
              onPointerLeave={() => onTouchInput({ brake: false })}
              aria-label="Brake"
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-red-400/40 bg-red-500/20 text-red-300 active:bg-red-500/40"
            >
              <ChevronDown className="h-6 w-6" />
            </button>
            <button
              type="button"
              onPointerDown={() => onTouchInput({ throttle: true })}
              onPointerUp={() => onTouchInput({ throttle: false })}
              onPointerLeave={() => onTouchInput({ throttle: false })}
              aria-label="Accelerate"
              className="flex h-12 w-14 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/25 text-amber-300 active:bg-amber-500/45"
            >
              <ChevronUp className="h-6 w-6" />
            </button>
          </div>

          <div className="hidden sm:block rounded-xl border border-white/12 bg-[#0a0d14]/84 px-4 py-3 min-w-[230px]">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="font-display text-4xl font-bold leading-none text-white tabular-nums">
                  {hud.speedKmh}
                </div>
                <div className="mt-1 text-[11px] font-medium text-slate-400">
                  KM/H {hud.isDrifting ? '· DRIFT' : ''}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-medium text-slate-400">Gear</div>
                <div className="font-display text-2xl font-bold leading-none text-amber-400 tabular-nums">
                  {hud.gear}
                </div>
              </div>
            </div>

            <div className="mt-2.5 flex items-center gap-1" aria-label="Engine RPM">
              {Array.from({ length: rpmSegments }).map((_, idx) => {
                const lit = idx < activeRpmSegments;
                let color = 'bg-white/12';
                if (lit) {
                  if (idx >= 13) color = 'bg-red-500';
                  else if (idx >= 10) color = 'bg-amber-400';
                  else color = 'bg-cyan-400';
                }
                return <div key={idx} className={`h-1.5 flex-1 rounded-xs ${color}`} />;
              })}
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              <Zap className={`h-3.5 w-3.5 shrink-0 ${hud.isBoosting ? 'text-cyan-300' : 'text-cyan-500'}`} />
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full transition-all duration-75 ${
                    hud.isBoosting ? 'bg-cyan-300' : 'bg-cyan-500'
                  }`}
                  style={{ width: `${hud.nitro}%` }}
                />
              </div>
              <span className="font-mono-num w-8 text-right text-[11px] text-slate-300">
                {hud.nitro}%
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
