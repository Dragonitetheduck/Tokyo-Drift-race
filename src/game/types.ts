export type GamePhase = 'menu' | 'countdown' | 'racing' | 'paused' | 'finished';

export type TimeOfDay = 'midnight' | 'rain' | 'dusk';

export type CameraMode = 'chase' | 'hood' | 'far';

export interface CarPaintOption {
  id: string;
  name: string;
  hex: string;
  caliperHex: string;
  metalness: number;
  roughness: number;
}

export const CAR_PAINTS: CarPaintOption[] = [
  { id: 'amber', name: 'Cyber Amber', hex: '#F59E0B', caliperHex: '#22D3EE', metalness: 0.28, roughness: 0.22 },
  { id: 'crimson', name: 'Trigger Crimson', hex: '#EF4444', caliperHex: '#FBBF24', metalness: 0.28, roughness: 0.22 },
  { id: 'cyan', name: 'Neo Cyan', hex: '#06B6D4', caliperHex: '#F59E0B', metalness: 0.3, roughness: 0.2 },
  { id: 'violet', name: 'Edgerunner Violet', hex: '#8B5CF6', caliperHex: '#22D3EE', metalness: 0.3, roughness: 0.22 },
  { id: 'pearl', name: 'Mecha Pearl', hex: '#E2E8F0', caliperHex: '#F43F5E', metalness: 0.22, roughness: 0.2 },
];

export interface RacerTelemetry {
  id: string;
  name: string;
  isPlayer: boolean;
  color: string;
  x: number;
  z: number;
  trackT: number;
  lap: number;
  totalProgress: number;
  position: number;
  finished: boolean;
  finishTimeMs: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  speedKmh: number;
  rpmRatio: number; // 0..1
  gear: number; // 1..6
  nitro: number; // 0..100
  isBoosting: boolean;
  isDrifting: boolean;
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  currentLapMs: number;
  bestLapMs: number | null;
  totalRaceMs: number;
  topSpeedKmh: number;
  cameraMode: CameraMode;
  wrongWay: boolean;
  racers: RacerTelemetry[];
  trackPathSvg: { x: number; y: number }[];
  webglUnavailable: boolean;
  carModelLabel: string;
  carLoadError: string | null;
}

export interface TouchInputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  boost: boolean;
}

export type GameMode = 'solo' | 'multiplayer';

export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface RoomPlayerInfo {
  id: string;
  name: string;
  paintId: string;
  slotIndex: number;
  ready: boolean;
  isHost: boolean;
}

export interface MultiplayerRoomState {
  code: string;
  isPublic: boolean;
  hostId: string;
  phase: RoomPhase;
  timeOfDay: TimeOfDay;
  fillWithAi: boolean;
  countdownMs: number;
  raceElapsedMs: number;
  players: RoomPlayerInfo[];
}

export interface RacerNetState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speedMs: number;
  steerAngle: number;
  isBoosting: boolean;
  isDrifting: boolean;
  crashPitch: number;
  crashRoll: number;
  crashFlash: number;
  trackT: number;
  lap: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number;
}

export interface RaceSnapshotPacket {
  serverTime: number;
  raceElapsedMs: number;
  players: { id: string; state: RacerNetState }[];
  aiStates: { id: string; slotIndex: number; state: RacerNetState }[];
}

export interface RaceImpactPacket {
  fromId: string;
  impulseVx: number;
  impulseVz: number;
  torqueY: number;
  impactSpd: number;
}
