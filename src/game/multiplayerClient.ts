import {
  ConnectionStatus,
  MultiplayerRoomState,
  RaceImpactPacket,
  RacerNetState,
  RaceSnapshotPacket,
  TimeOfDay,
} from './types';

export interface MultiplayerClientCallbacks {
  onStatusChange: (status: ConnectionStatus) => void;
  onRoomState: (room: MultiplayerRoomState, selfId: string) => void;
  onRoomLeft: () => void;
  onRaceSnapshot: (packet: RaceSnapshotPacket) => void;
  onRaceImpact: (impact: RaceImpactPacket) => void;
  onError: (message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'idle';
  private pendingMessages: string[] = [];
  private callbacks: MultiplayerClientCallbacks;
  private disposed = false;
  private seq = 0;

  constructor(callbacks: MultiplayerClientCallbacks) {
    this.callbacks = callbacks;
  }

  private setStatus(next: ConnectionStatus) {
    this.status = next;
    this.callbacks.onStatusChange(next);
  }

  private ensureSocket(): WebSocket {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return this.ws;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.setStatus('connecting');

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.disposed) {
        ws.close();
        return;
      }
      this.setStatus('connected');
      while (this.pendingMessages.length > 0 && ws.readyState === WebSocket.OPEN) {
        const msg = this.pendingMessages.shift();
        if (msg) ws.send(msg);
      }
    };

    ws.onmessage = (event) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!data || typeof data.type !== 'string') return;

      switch (data.type) {
        case 'room:state':
          if (data.room && typeof data.selfId === 'string') {
            this.callbacks.onRoomState(data.room as MultiplayerRoomState, data.selfId);
          }
          break;
        case 'room:left':
          this.callbacks.onRoomLeft();
          break;
        case 'race:snapshot':
          this.callbacks.onRaceSnapshot(data as unknown as RaceSnapshotPacket);
          break;
        case 'race:impact':
          this.callbacks.onRaceImpact(data as unknown as RaceImpactPacket);
          break;
        case 'error':
          if (typeof data.message === 'string') {
            this.callbacks.onError(data.message);
          }
          break;
      }
    };

    ws.onerror = () => {
      if (!this.disposed) {
        this.setStatus('error');
        this.callbacks.onError('Unable to reach multiplayer server.');
      }
    };

    ws.onclose = () => {
      this.ws = null;
      if (!this.disposed && this.status !== 'idle') {
        this.setStatus('idle');
      }
    };

    return ws;
  }

  private send(payload: unknown) {
    if (this.disposed) return;
    const raw = JSON.stringify(payload);
    const ws = this.ensureSocket();
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(raw);
    } else {
      this.pendingMessages.push(raw);
    }
  }

  public createRoom(name: string, paintId: string, isPublic: boolean, timeOfDay: TimeOfDay) {
    this.send({ type: 'room:create', name, paintId, isPublic, timeOfDay, fillWithAi: true });
  }

  public joinRoom(code: string, name: string, paintId: string) {
    this.send({ type: 'room:join', code, name, paintId });
  }

  public quickMatch(name: string, paintId: string, timeOfDay: TimeOfDay) {
    this.send({ type: 'room:quick', name, paintId, timeOfDay });
  }

  public updateProfile(name: string, paintId: string, ready?: boolean) {
    this.send({ type: 'room:profile', name, paintId, ready });
  }

  public updateRoomSettings(settings: { fillWithAi?: boolean; timeOfDay?: TimeOfDay }) {
    this.send({ type: 'room:settings', ...settings });
  }

  public startRace() {
    this.seq = 0;
    this.send({ type: 'race:start' });
  }

  public requestRematch() {
    this.seq = 0;
    this.send({ type: 'race:rematch' });
  }

  public leaveRoom() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'room:leave' }));
    }
    this.pendingMessages = [];
  }

  public sendTelemetry(
    state: RacerNetState,
    aiStates?: { id: string; slotIndex: number; state: RacerNetState }[]
  ) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.seq += 1;
    this.ws.send(
      JSON.stringify({
        type: 'race:telemetry',
        seq: this.seq,
        state,
        aiStates,
      })
    );
  }

  public sendImpact(targetId: string, impulseVx: number, impulseVz: number, torqueY: number, impactSpd: number) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'race:impact',
        targetId,
        impulseVx,
        impulseVz,
        torqueY,
        impactSpd,
      })
    );
  }

  public dispose() {
    this.disposed = true;
    this.pendingMessages = [];
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }
}
