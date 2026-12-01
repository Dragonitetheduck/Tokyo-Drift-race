import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_PLAYERS_PER_ROOM = 4;
const TOTAL_LAPS = 3;
const COUNTDOWN_DURATION_MS = 3200;
const ALLOWED_PAINTS = new Set(['amber', 'crimson', 'cyan', 'violet', 'pearl']);
const ALLOWED_TIMES = new Set(['midnight', 'rain', 'dusk']);
const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

type TimeOfDay = 'midnight' | 'rain' | 'dusk';
type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

interface RacerNetState {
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

interface RoomPlayer {
  id: string;
  ws: WebSocket;
  name: string;
  paintId: string;
  slotIndex: number;
  ready: boolean;
  isAlive: boolean;
  state: RacerNetState;
  lastSeq: number;
}

interface AiNetEntry {
  id: string;
  slotIndex: number;
  state: RacerNetState;
}

interface RaceRoom {
  code: string;
  isPublic: boolean;
  hostId: string;
  phase: RoomPhase;
  timeOfDay: TimeOfDay;
  fillWithAi: boolean;
  countdownStartMs: number;
  raceStartMs: number;
  players: Map<string, RoomPlayer>;
  aiStates: AiNetEntry[];
  emptySinceMs: number | null;
}

const rooms = new Map<string, RaceRoom>();
const socketToMember = new Map<WebSocket, { roomCode: string; playerId: string }>();

function defaultState(): RacerNetState {
  return {
    x: 0,
    y: 0.2,
    z: 0,
    yaw: 0,
    vx: 0,
    vz: 0,
    speedMs: 0,
    steerAngle: 0,
    isBoosting: false,
    isDrifting: false,
    crashPitch: 0,
    crashRoll: 0,
    crashFlash: 0,
    trackT: 0.98,
    lap: 1,
    totalProgress: -0.02,
    finished: false,
    finishTimeMs: 0,
  };
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Driver';
}

function sanitizePaint(raw: unknown): string {
  return typeof raw === 'string' && ALLOWED_PAINTS.has(raw) ? raw : 'amber';
}

function sanitizeTimeOfDay(raw: unknown): TimeOfDay {
  return typeof raw === 'string' && ALLOWED_TIMES.has(raw) ? (raw as TimeOfDay) : 'midnight';
}

function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,8}$/.test(code) ? code : null;
}

function clampFinite(val: unknown, min: number, max: number, fallback = 0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeNetState(raw: unknown, prev: RacerNetState): RacerNetState {
  if (!raw || typeof raw !== 'object') return prev;
  const s = raw as Record<string, unknown>;
  const lap = Math.floor(clampFinite(s.lap, 1, TOTAL_LAPS + 1, prev.lap));
  const finished = Boolean(s.finished) || lap > TOTAL_LAPS;
  return {
    x: clampFinite(s.x, -4000, 4000, prev.x),
    y: clampFinite(s.y, -50, 200, prev.y),
    z: clampFinite(s.z, -4000, 4000, prev.z),
    yaw: clampFinite(s.yaw, -10000, 10000, prev.yaw),
    vx: clampFinite(s.vx, -120, 120, prev.vx),
    vz: clampFinite(s.vz, -120, 120, prev.vz),
    speedMs: clampFinite(s.speedMs, 0, 120, prev.speedMs),
    steerAngle: clampFinite(s.steerAngle, -1.2, 1.2, prev.steerAngle),
    isBoosting: Boolean(s.isBoosting),
    isDrifting: Boolean(s.isDrifting),
    crashPitch: clampFinite(s.crashPitch, -1, 1, 0),
    crashRoll: clampFinite(s.crashRoll, -1, 1, 0),
    crashFlash: clampFinite(s.crashFlash, 0, 1, 0),
    trackT: clampFinite(s.trackT, 0, 1, prev.trackT),
    lap,
    totalProgress: clampFinite(s.totalProgress, -1, TOTAL_LAPS + 1, prev.totalProgress),
    finished,
    finishTimeMs: finished
      ? prev.finished && prev.finishTimeMs > 0
        ? prev.finishTimeMs
        : clampFinite(s.finishTimeMs, 0, 36000000, 0)
      : 0,
  };
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 16; attempt++) {
    const bytes = crypto.randomBytes(5);
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoom(room: RaceRoom) {
  const now = Date.now();
  const countdownMs =
    room.phase === 'countdown'
      ? Math.max(0, COUNTDOWN_DURATION_MS - (now - room.countdownStartMs))
      : 0;

  return {
    code: room.code,
    isPublic: room.isPublic,
    hostId: room.hostId,
    phase: room.phase,
    timeOfDay: room.timeOfDay,
    fillWithAi: room.fillWithAi,
    countdownMs,
    raceElapsedMs: room.phase === 'racing' || room.phase === 'finished' ? Math.max(0, now - room.raceStartMs) : 0,
    players: Array.from(room.players.values())
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((p) => ({
        id: p.id,
        name: p.name,
        paintId: p.paintId,
        slotIndex: p.slotIndex,
        ready: p.ready,
        isHost: p.id === room.hostId,
      })),
  };
}

function broadcastRoomState(room: RaceRoom) {
  const snapshot = serializeRoom(room);
  for (const player of room.players.values()) {
    sendJson(player.ws, { type: 'room:state', room: snapshot, selfId: player.id });
  }
}

function assignFreeSlot(room: RaceRoom): number {
  const used = new Set<number>();
  for (const p of room.players.values()) {
    used.add(p.slotIndex);
  }
  for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
    if (!used.has(i)) return i;
  }
  return 0;
}

function removePlayerFromCurrentRoom(ws: WebSocket) {
  const membership = socketToMember.get(ws);
  if (!membership) return;
  socketToMember.delete(ws);

  const room = rooms.get(membership.roomCode);
  if (!room) return;

  room.players.delete(membership.playerId);

  if (room.players.size === 0) {
    room.emptySinceMs = Date.now();
    return;
  }

  if (room.hostId === membership.playerId) {
    const nextHost = Array.from(room.players.values()).sort((a, b) => a.slotIndex - b.slotIndex)[0];
    if (nextHost) {
      room.hostId = nextHost.id;
      nextHost.ready = true;
    }
  }

  broadcastRoomState(room);
}

function joinRoomInternal(
  ws: WebSocket,
  room: RaceRoom,
  name: string,
  paintId: string
): boolean {
  if (room.players.size >= MAX_PLAYERS_PER_ROOM) {
    sendJson(ws, { type: 'error', message: `Room ${room.code} is full (max 4 racers).` });
    return false;
  }
  if (room.phase !== 'lobby') {
    sendJson(ws, { type: 'error', message: `Room ${room.code} already started racing.` });
    return false;
  }

  removePlayerFromCurrentRoom(ws);

  const id = crypto.randomUUID();
  const slotIndex = assignFreeSlot(room);
  const isFirst = room.players.size === 0;
  if (isFirst) {
    room.hostId = id;
  }
  room.emptySinceMs = null;

  const player: RoomPlayer = {
    id,
    ws,
    name,
    paintId,
    slotIndex,
    ready: isFirst,
    isAlive: true,
    state: defaultState(),
    lastSeq: 0,
  };

  room.players.set(id, player);
  socketToMember.set(ws, { roomCode: room.code, playerId: id });
  broadcastRoomState(room);
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api') || req.originalUrl.startsWith('/ws')) {
        return next();
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws) => {
    let alive = true;
    ws.on('pong', () => {
      alive = true;
    });

    const heartbeat = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }, 15000);

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString('utf-8')) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;
      const type = msg.type;

      if (type === 'room:create') {
        const name = sanitizeName(msg.name);
        const paintId = sanitizePaint(msg.paintId);
        const isPublic = Boolean(msg.isPublic);
        const timeOfDay = sanitizeTimeOfDay(msg.timeOfDay);
        const code = generateRoomCode();

        const room: RaceRoom = {
          code,
          isPublic,
          hostId: '',
          phase: 'lobby',
          timeOfDay,
          fillWithAi: msg.fillWithAi !== false,
          countdownStartMs: 0,
          raceStartMs: 0,
          players: new Map(),
          aiStates: [],
          emptySinceMs: null,
        };
        rooms.set(code, room);
        joinRoomInternal(ws, room, name, paintId);
        return;
      }

      if (type === 'room:join') {
        const code = sanitizeRoomCode(msg.code);
        if (!code) {
          sendJson(ws, { type: 'error', message: 'Enter a valid room code (4-8 characters).' });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', message: `Room ${code} was not found.` });
          return;
        }
        joinRoomInternal(ws, room, sanitizeName(msg.name), sanitizePaint(msg.paintId));
        return;
      }

      if (type === 'room:quick') {
        const name = sanitizeName(msg.name);
        const paintId = sanitizePaint(msg.paintId);
        const timeOfDay = sanitizeTimeOfDay(msg.timeOfDay);

        let openRoom: RaceRoom | null = null;
        for (const candidate of rooms.values()) {
          if (
            candidate.isPublic &&
            candidate.phase === 'lobby' &&
            candidate.players.size > 0 &&
            candidate.players.size < MAX_PLAYERS_PER_ROOM
          ) {
            openRoom = candidate;
            break;
          }
        }

        if (!openRoom) {
          const code = generateRoomCode();
          openRoom = {
            code,
            isPublic: true,
            hostId: '',
            phase: 'lobby',
            timeOfDay,
            fillWithAi: true,
            countdownStartMs: 0,
            raceStartMs: 0,
            players: new Map(),
            aiStates: [],
            emptySinceMs: null,
          };
          rooms.set(code, openRoom);
        }

        joinRoomInternal(ws, openRoom, name, paintId);
        return;
      }

      if (type === 'room:leave') {
        removePlayerFromCurrentRoom(ws);
        sendJson(ws, { type: 'room:left' });
        return;
      }

      const member = socketToMember.get(ws);
      if (!member) return;
      const room = rooms.get(member.roomCode);
      if (!room) return;
      const player = room.players.get(member.playerId);
      if (!player) return;

      if (type === 'room:profile') {
        player.name = sanitizeName(msg.name);
        player.paintId = sanitizePaint(msg.paintId);
        if (typeof msg.ready === 'boolean' && player.id !== room.hostId) {
          player.ready = msg.ready;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:settings') {
        if (player.id !== room.hostId || room.phase !== 'lobby') return;
        if (typeof msg.fillWithAi === 'boolean') {
          room.fillWithAi = msg.fillWithAi;
        }
        if (msg.timeOfDay !== undefined) {
          room.timeOfDay = sanitizeTimeOfDay(msg.timeOfDay);
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'race:start') {
        if (player.id !== room.hostId || room.phase !== 'lobby') return;
        room.phase = 'countdown';
        room.countdownStartMs = Date.now();
        room.raceStartMs = room.countdownStartMs + COUNTDOWN_DURATION_MS;
        room.aiStates = [];
        for (const p of room.players.values()) {
          p.state = defaultState();
          p.lastSeq = 0;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'race:rematch') {
        if (player.id !== room.hostId) return;
        room.phase = 'lobby';
        room.countdownStartMs = 0;
        room.raceStartMs = 0;
        room.aiStates = [];
        for (const p of room.players.values()) {
          p.state = defaultState();
          p.ready = p.id === room.hostId;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'race:telemetry') {
        if (room.phase !== 'racing' && room.phase !== 'countdown') return;
        const seq = typeof msg.seq === 'number' && Number.isFinite(msg.seq) ? msg.seq : player.lastSeq + 1;
        if (seq < player.lastSeq) return;
        player.lastSeq = seq;
        player.state = sanitizeNetState(msg.state, player.state);

        if (player.id === room.hostId && Array.isArray(msg.aiStates)) {
          room.aiStates = msg.aiStates
            .slice(0, MAX_PLAYERS_PER_ROOM - 1)
            .map((entry) => {
              const rec = entry as Record<string, unknown>;
              const slotIndex = Math.floor(clampFinite(rec?.slotIndex, 0, MAX_PLAYERS_PER_ROOM - 1, 0));
              const id = typeof rec?.id === 'string' ? rec.id.slice(0, 24) : `ai-${slotIndex}`;
              const prevAi = room.aiStates.find((a) => a.id === id)?.state ?? defaultState();
              return {
                id,
                slotIndex,
                state: sanitizeNetState(rec?.state, prevAi),
              };
            });
        }
        return;
      }

      if (type === 'race:impact') {
        if (room.phase !== 'racing') return;
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const targetPlayer = room.players.get(targetId);
        if (!targetPlayer || targetPlayer.id === player.id) return;

        sendJson(targetPlayer.ws, {
          type: 'race:impact',
          fromId: player.id,
          impulseVx: clampFinite(msg.impulseVx, -60, 60, 0),
          impulseVz: clampFinite(msg.impulseVz, -60, 60, 0),
          torqueY: clampFinite(msg.torqueY, -3, 3, 0),
          impactSpd: clampFinite(msg.impactSpd, 0, 90, 5),
        });
      }
    });

    ws.on('close', () => {
      clearInterval(heartbeat);
      removePlayerFromCurrentRoom(ws);
    });

    ws.on('error', () => {
      clearInterval(heartbeat);
      removePlayerFromCurrentRoom(ws);
    });
  });

  // Authoritative 30Hz room simulation & state broadcast loop
  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.players.size === 0) {
        if (room.emptySinceMs !== null && now - room.emptySinceMs > 30000) {
          rooms.delete(code);
        }
        continue;
      }

      if (room.phase === 'countdown' && now >= room.raceStartMs) {
        room.phase = 'racing';
        broadcastRoomState(room);
      }

      if (room.phase === 'racing' || room.phase === 'countdown') {
        const playersPayload = Array.from(room.players.values()).map((p) => ({
          id: p.id,
          state: p.state,
        }));

        const allPlayersFinished =
          room.players.size > 0 && Array.from(room.players.values()).every((p) => p.state.finished);
        if (allPlayersFinished && room.phase === 'racing') {
          room.phase = 'finished';
          broadcastRoomState(room);
        }

        const raceElapsedMs = room.phase === 'racing' ? Math.max(0, now - room.raceStartMs) : 0;
        const packet = {
          type: 'race:snapshot',
          serverTime: now,
          raceElapsedMs,
          players: playersPayload,
          aiStates: room.aiStates,
        };
        for (const p of room.players.values()) {
          sendJson(p.ws, packet);
        }
      }
    }
  }, 33);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Tokyo Drift multiplayer server running on port ${PORT}`);
  });
}

void startServer();
