import * as THREE from 'three';
import {
  CAR_PAINTS,
  CameraMode,
  CarPaintOption,
  GamePhase,
  HudSnapshot,
  MultiplayerRoomState,
  RaceImpactPacket,
  RacerNetState,
  RaceSnapshotPacket,
  RacerTelemetry,
  TimeOfDay,
  TouchInputState,
} from './types';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { createSkyAndLighting, SkyAndLightingRig } from './sky';
import { createGtCarModel, GtCarModel } from './carModel';
import { CircuitTrack, createCircuitTrack } from './track';
import { createParticleSystem, ParticleSystem } from './particles';
import { RaceAudioEngine } from './audio';
import type { MultiplayerClient } from './multiplayerClient';

interface RacerEntity {
  id: string;
  name: string;
  isPlayer: boolean;
  controlType: 'player' | 'ai' | 'remote';
  slotIndex: number;
  paintId: string;
  color: string;
  model: GtCarModel;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speedMs: number;
  steerAngle: number;
  nitro: number;
  isBoosting: boolean;
  isDrifting: boolean;
  lateralAccel: number;
  longitudinalAccel: number;
  angVelY: number;
  vy: number;
  crashPitch: number;
  crashRoll: number;
  crashFlash: number;
  impactCooldown: number;
  trackIndex: number;
  trackT: number;
  lap: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number;
  aiTargetOffset: number;
  aiSpeedFactor: number;
  aiSkillPhase: number;
  aiStunTimer: number;
  aiStuckTimer: number;
  hasNetUpdate: boolean;
  netTargetX: number;
  netTargetY: number;
  netTargetZ: number;
  netTargetYaw: number;
  netTargetVx: number;
  netTargetVz: number;
  netTargetSpeedMs: number;
  netTargetSteer: number;
  netTargetBoosting: boolean;
  netTargetDrifting: boolean;
  netTargetCrashPitch: number;
  netTargetCrashRoll: number;
  netTargetCrashFlash: number;
}

const TOTAL_LAPS = 3;
const MAX_SPEED_MS = 69.5;
const NITRO_MAX_SPEED_MS = 84.0;

const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RaceEngine {
  private container: HTMLElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private isSoftwareGl = false;

  private textures!: ProceduralTextureSet;
  private skyRig!: SkyAndLightingRig;
  private track!: CircuitTrack;
  private particles!: ParticleSystem;
  private racers: RacerEntity[] = [];
  private player!: RacerEntity;
  public audio = new RaceAudioEngine();

  private phase: GamePhase = 'menu';
  private timeOfDay: TimeOfDay = 'midnight';
  private playerPaint: CarPaintOption = CAR_PAINTS[0];
  private cameraMode: CameraMode = 'chase';
  private carModelLabel = 'Sculpted GT';
  private carLoadError: string | null = null;

  private countdownTimer = 0;
  private lastCountdownBeep = 4;
  private raceElapsedMs = 0;
  private currentLapStartMs = 0;
  private bestLapMs: number | null = null;
  private topSpeedKmh = 0;
  private wrongWay = false;

  private keys = new Set<string>();
  private touchInput: TouchInputState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    boost: false,
  };

  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private hudEmitAccum = 0;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private webglUnavailable = false;

  private camPos = new THREE.Vector3(0, 5, 72);
  private camLook = new THREE.Vector3(0, 1, 50);
  private camShake = 0;
  private camFov = 60;
  private sunDirScratch = new THREE.Vector3();
  private neonLightCyan!: THREE.PointLight;
  private neonLightWarm!: THREE.PointLight;

  private isMultiplayer = false;
  private isMultiplayerHost = false;
  private multiplayerPaused = false;
  private multiplayerClient: MultiplayerClient | null = null;
  private telemetryAccum = 0;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.initScene();
  }

  private initScene() {
    this.isSoftwareGl = detectSoftwareWebGL();

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      this.webglUnavailable = true;
      this.emitHud();
      return;
    }

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    this.container.appendChild(canvas);

    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.25, 1100);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.skyRig = createSkyAndLighting(this.scene, this.renderer, this.isSoftwareGl);
    this.track = createCircuitTrack(this.textures, !this.isSoftwareGl, width, height);
    this.scene.add(this.track.group);

    this.particles = createParticleSystem(this.textures);
    this.scene.add(this.particles.points);

    this.neonLightCyan = new THREE.PointLight(0x22d3ee, 28, 36, 1.6);
    this.neonLightWarm = new THREE.PointLight(0xf43f5e, 28, 36, 1.6);
    this.scene.add(this.neonLightCyan, this.neonLightWarm);

    this.setupRacers();
    this.applyTimeOfDay(this.timeOfDay);
    this.resetGridPositions();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { capture: true });
    window.addEventListener('keyup', this.handleKeyUp, { capture: true });
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    canvas.addEventListener('pointerdown', this.handleCanvasPointerDown);

    this.emitHud();
    this.lastTime = performance.now();
    this.tick();
  }

  private createEntity(params: {
    id: string;
    name: string;
    isPlayer: boolean;
    controlType: 'player' | 'ai' | 'remote';
    slotIndex: number;
    paint: CarPaintOption;
    model: GtCarModel;
    aiOffset?: number;
    aiSpeedFactor?: number;
    aiSkillPhase?: number;
  }): RacerEntity {
    return {
      id: params.id,
      name: params.name,
      isPlayer: params.isPlayer,
      controlType: params.controlType,
      slotIndex: params.slotIndex,
      paintId: params.paint.id,
      color: params.paint.hex,
      model: params.model,
      x: 0,
      y: 0.2,
      z: 0,
      yaw: 0,
      vx: 0,
      vz: 0,
      speedMs: 0,
      steerAngle: 0,
      nitro: 100,
      isBoosting: false,
      isDrifting: false,
      lateralAccel: 0,
      longitudinalAccel: 0,
      angVelY: 0,
      vy: 0,
      crashPitch: 0,
      crashRoll: 0,
      crashFlash: 0,
      impactCooldown: 0,
      trackIndex: 0,
      trackT: 0,
      lap: 1,
      totalProgress: 0,
      finished: false,
      finishTimeMs: 0,
      aiTargetOffset: params.aiOffset ?? 0,
      aiSpeedFactor: params.aiSpeedFactor ?? 1,
      aiSkillPhase: params.aiSkillPhase ?? 0,
      aiStunTimer: 0,
      aiStuckTimer: 0,
      hasNetUpdate: false,
      netTargetX: 0,
      netTargetY: 0.2,
      netTargetZ: 0,
      netTargetYaw: 0,
      netTargetVx: 0,
      netTargetVz: 0,
      netTargetSpeedMs: 0,
      netTargetSteer: 0,
      netTargetBoosting: false,
      netTargetDrifting: false,
      netTargetCrashPitch: 0,
      netTargetCrashRoll: 0,
      netTargetCrashFlash: 0,
    };
  }

  private setupRacers() {
    const playerModel = createGtCarModel(this.playerPaint, this.textures, false, () => {
      if (this.carModelLabel === 'Sculpted GT') {
        this.carModelLabel = 'GT Supercar (.glb)';
        this.emitHud();
      }
    });
    this.scene.add(playerModel.root);
    this.player = this.createEntity({
      id: 'player',
      name: 'You',
      isPlayer: true,
      controlType: 'player',
      slotIndex: 0,
      paint: this.playerPaint,
      model: playerModel,
    });

    const aiConfigs = [
      { id: 'ai-1', name: 'K. Takahashi', paint: CAR_PAINTS[1], offset: -2.1, speedFactor: 0.94, slot: 1 },
      { id: 'ai-2', name: 'R. Kurosawa', paint: CAR_PAINTS[2], offset: 2.1, speedFactor: 0.91, slot: 2 },
      { id: 'ai-3', name: 'V. Mercer', paint: CAR_PAINTS[3], offset: -0.5, speedFactor: 0.87, slot: 3 },
    ];

    this.racers = [this.player];
    aiConfigs.forEach((cfg, idx) => {
      const model = createGtCarModel(cfg.paint, this.textures, false);
      this.scene.add(model.root);
      this.racers.push(
        this.createEntity({
          id: cfg.id,
          name: cfg.name,
          isPlayer: false,
          controlType: 'ai',
          slotIndex: cfg.slot,
          paint: cfg.paint,
          model,
          aiOffset: cfg.offset,
          aiSpeedFactor: cfg.speedFactor,
          aiSkillPhase: idx * 1.9,
        })
      );
    });
  }

  public setMultiplayerClient(client: MultiplayerClient | null) {
    this.multiplayerClient = client;
  }

  public syncMultiplayerRoom(room: MultiplayerRoomState, selfId: string) {
    if (!this.scene || !this.player) return;

    const wasMultiplayer = this.isMultiplayer;
    this.isMultiplayer = true;
    this.isMultiplayerHost = room.hostId === selfId;

    if (room.timeOfDay !== this.timeOfDay) {
      this.applyTimeOfDay(room.timeOfDay);
    }

    const me = room.players.find((p) => p.id === selfId);
    if (!me) return;

    // Preserve existing models when IDs match; dispose removed non-player models
    const existingById = new Map<string, RacerEntity>();
    for (const r of this.racers) {
      if (!r.isPlayer) {
        existingById.set(r.id, r);
      }
    }

    const myPaint = CAR_PAINTS.find((c) => c.id === me.paintId) ?? this.playerPaint;
    this.playerPaint = myPaint;
    this.player.id = me.id;
    this.player.name = `${me.name} (You)`;
    this.player.slotIndex = me.slotIndex;
    this.player.paintId = myPaint.id;
    this.player.color = myPaint.hex;
    this.player.model.setPaint(myPaint);

    const nextRacers: RacerEntity[] = [this.player];
    const usedSlots = new Set<number>([me.slotIndex]);
    const keptIds = new Set<string>();

    for (const p of room.players) {
      if (p.id === selfId) continue;
      usedSlots.add(p.slotIndex);
      const paint = CAR_PAINTS.find((c) => c.id === p.paintId) ?? CAR_PAINTS[1];
      let entity = existingById.get(p.id);
      if (entity && entity.controlType === 'remote') {
        entity.name = p.name;
        entity.slotIndex = p.slotIndex;
        if (entity.paintId !== paint.id) {
          entity.paintId = paint.id;
          entity.color = paint.hex;
          entity.model.setPaint(paint);
        }
      } else {
        const model = createGtCarModel(paint, this.textures, false);
        this.scene.add(model.root);
        entity = this.createEntity({
          id: p.id,
          name: p.name,
          isPlayer: false,
          controlType: 'remote',
          slotIndex: p.slotIndex,
          paint,
          model,
        });
      }
      keptIds.add(entity.id);
      nextRacers.push(entity);
    }

    if (room.fillWithAi) {
      const aiTemplates = [
        { id: 'ai-slot-0', name: 'K. Takahashi', paint: CAR_PAINTS[1], offset: -2.0, speed: 0.93 },
        { id: 'ai-slot-1', name: 'R. Kurosawa', paint: CAR_PAINTS[2], offset: 2.0, speed: 0.9 },
        { id: 'ai-slot-2', name: 'V. Mercer', paint: CAR_PAINTS[3], offset: -0.6, speed: 0.87 },
        { id: 'ai-slot-3', name: 'S. Mizuno', paint: CAR_PAINTS[4], offset: 0.9, speed: 0.85 },
      ];
      for (let slot = 0; slot < 4; slot++) {
        if (usedSlots.has(slot)) continue;
        const tmpl = aiTemplates[slot];
        let entity = existingById.get(tmpl.id);
        if (entity && entity.controlType === 'ai') {
          entity.slotIndex = slot;
        } else {
          const model = createGtCarModel(tmpl.paint, this.textures, false);
          this.scene.add(model.root);
          entity = this.createEntity({
            id: tmpl.id,
            name: tmpl.name,
            isPlayer: false,
            controlType: 'ai',
            slotIndex: slot,
            paint: tmpl.paint,
            model,
            aiOffset: tmpl.offset,
            aiSpeedFactor: tmpl.speed,
            aiSkillPhase: slot * 1.7,
          });
        }
        keptIds.add(entity.id);
        nextRacers.push(entity);
      }
    }

    for (const [id, oldEntity] of existingById.entries()) {
      if (!keptIds.has(id)) {
        this.scene.remove(oldEntity.model.root);
        oldEntity.model.dispose();
      }
    }

    this.racers = nextRacers.sort((a, b) => a.slotIndex - b.slotIndex);

    if (room.phase === 'lobby') {
      this.phase = 'menu';
      this.multiplayerPaused = false;
      this.resetGridPositions();
    } else if (room.phase === 'countdown') {
      if (!wasMultiplayer || this.phase === 'menu' || this.phase === 'finished') {
        this.audio.init();
        this.resetGridPositions();
        this.multiplayerPaused = false;
        this.phase = 'countdown';
        this.countdownTimer = Math.max(0.1, room.countdownMs / 1000);
        this.lastCountdownBeep = Math.ceil(this.countdownTimer) + 1;
        this.track.setCountdownLights(1);
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        window.focus();
      }
    } else if (room.phase === 'racing') {
      if (this.phase !== 'racing') {
        this.phase = 'racing';
        this.multiplayerPaused = false;
        this.raceElapsedMs = room.raceElapsedMs;
        this.currentLapStartMs = 0;
        this.track.setCountdownLights(4);
        this.audio.playCountdownBeep(true);
      }
    } else if (room.phase === 'finished') {
      this.phase = 'finished';
      this.multiplayerPaused = false;
      this.audio.updateEngine(0, 0, 0, false, false, 0);
    }

    this.emitHud();
  }

  public exitMultiplayer() {
    if (!this.isMultiplayer) return;
    this.isMultiplayer = false;
    this.isMultiplayerHost = false;
    this.multiplayerPaused = false;

    for (const r of this.racers) {
      if (!r.isPlayer) {
        this.scene.remove(r.model.root);
        r.model.dispose();
      }
    }

    this.player.id = 'player';
    this.player.name = 'You';
    this.player.slotIndex = 0;

    const aiConfigs = [
      { id: 'ai-1', name: 'K. Takahashi', paint: CAR_PAINTS[1], offset: -2.1, speedFactor: 0.94, slot: 1 },
      { id: 'ai-2', name: 'R. Kurosawa', paint: CAR_PAINTS[2], offset: 2.1, speedFactor: 0.91, slot: 2 },
      { id: 'ai-3', name: 'V. Mercer', paint: CAR_PAINTS[3], offset: -0.5, speedFactor: 0.87, slot: 3 },
    ];

    this.racers = [this.player];
    aiConfigs.forEach((cfg, idx) => {
      const model = createGtCarModel(cfg.paint, this.textures, false);
      this.scene.add(model.root);
      this.racers.push(
        this.createEntity({
          id: cfg.id,
          name: cfg.name,
          isPlayer: false,
          controlType: 'ai',
          slotIndex: cfg.slot,
          paint: cfg.paint,
          model,
          aiOffset: cfg.offset,
          aiSpeedFactor: cfg.speedFactor,
          aiSkillPhase: idx * 1.9,
        })
      );
    });

    this.phase = 'menu';
    this.resetGridPositions();
    this.audio.updateEngine(0, 0, 0, false, false, 0);
    this.emitHud();
  }

  public applyRaceSnapshot(packet: RaceSnapshotPacket) {
    if (!this.isMultiplayer) return;
    if (this.phase === 'racing') {
      this.raceElapsedMs = packet.raceElapsedMs;
    }

    for (const p of packet.players) {
      if (p.id === this.player.id) continue;
      const target = this.racers.find((r) => r.id === p.id && r.controlType === 'remote');
      if (target) {
        this.applyNetStateToEntity(target, p.state);
      }
    }

    if (!this.isMultiplayerHost && Array.isArray(packet.aiStates)) {
      for (const ai of packet.aiStates) {
        const target = this.racers.find((r) => r.id === ai.id && r.controlType === 'ai');
        if (target) {
          this.applyNetStateToEntity(target, ai.state);
        }
      }
    }
  }

  private applyNetStateToEntity(target: RacerEntity, s: RacerNetState) {
    target.netTargetX = s.x;
    target.netTargetY = s.y;
    target.netTargetZ = s.z;
    target.netTargetYaw = s.yaw;
    target.netTargetVx = s.vx;
    target.netTargetVz = s.vz;
    target.netTargetSpeedMs = s.speedMs;
    target.netTargetSteer = s.steerAngle;
    target.netTargetBoosting = s.isBoosting;
    target.netTargetDrifting = s.isDrifting;
    target.netTargetCrashPitch = s.crashPitch;
    target.netTargetCrashRoll = s.crashRoll;
    target.netTargetCrashFlash = s.crashFlash;
    target.trackT = s.trackT;
    target.lap = s.lap;
    target.totalProgress = s.totalProgress;
    target.finished = s.finished;
    target.finishTimeMs = s.finishTimeMs;
    if (!target.hasNetUpdate) {
      target.x = s.x;
      target.y = s.y;
      target.z = s.z;
      target.yaw = s.yaw;
      target.vx = s.vx;
      target.vz = s.vz;
      target.speedMs = s.speedMs;
      target.hasNetUpdate = true;
    }
  }

  public applyRemoteImpact(impact: RaceImpactPacket) {
    if (!this.isMultiplayer || this.phase !== 'racing' || !this.player) return;
    const p = this.player;
    p.vx += impact.impulseVx;
    p.vz += impact.impulseVz;
    p.angVelY += impact.torqueY;

    const spd = Math.max(0, impact.impactSpd);
    if (spd > 4) {
      const hop = THREE.MathUtils.clamp(spd * 0.08, 0.6, 2.4);
      p.vy = Math.max(p.vy, hop);
      p.crashPitch += THREE.MathUtils.clamp(spd * 0.008, 0.04, 0.16);
      p.crashFlash = 0.25;
      const severity = THREE.MathUtils.clamp(spd / 28, 0.25, 1.0);
      this.camShake = Math.max(this.camShake, 0.16 + severity * 0.42);
      this.camFov -= severity * 4.0;
      this.audio.playCrash(severity);

      for (let s = 0; s < 8; s++) {
        this.particles.emitSpark(
          p.x,
          p.y + 0.55,
          p.z,
          (Math.random() - 0.5) * 11,
          2.5 + Math.random() * 4.5,
          (Math.random() - 0.5) * 11
        );
      }
    }
  }

  public async loadCustomCar(file: File) {
    if (!this.player) return;
    this.carLoadError = null;
    try {
      await this.player.model.equipCustomGlb(file);
      this.carModelLabel = file.name.replace(/\.(glb|gltf)$/i, '');
      this.emitHud();
    } catch {
      this.carLoadError = 'Could not read .glb/.gltf model.';
      this.emitHud();
    }
  }

  private resetGridPositions() {
    const gridSlots = [
      { t: 0.972, lateral: 2.25 },
      { t: 0.979, lateral: -2.25 },
      { t: 0.986, lateral: 2.25 },
      { t: 0.993, lateral: -2.25 },
    ];

    this.racers.forEach((r) => {
      const slot = gridSlots[r.slotIndex % gridSlots.length];
      const pt = this.track.curve.getPointAt(slot.t);
      const tan = this.track.curve.getTangentAt(slot.t).normalize();
      const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();

      const pos = pt.clone().addScaledVector(right, slot.lateral);
      r.x = pos.x;
      r.y = pos.y;
      r.z = pos.z;
      r.yaw = Math.atan2(-tan.x, -tan.z);
      r.vx = 0;
      r.vz = 0;
      r.speedMs = 0;
      r.steerAngle = 0;
      r.nitro = 100;
      r.isBoosting = false;
      r.isDrifting = false;
      r.lateralAccel = 0;
      r.longitudinalAccel = 0;
      r.angVelY = 0;
      r.vy = 0;
      r.crashPitch = 0;
      r.crashRoll = 0;
      r.crashFlash = 0;
      r.impactCooldown = 0;
      r.aiStunTimer = 0;
      r.aiStuckTimer = 0;
      r.hasNetUpdate = false;
      r.lap = 1;
      r.finished = false;
      r.finishTimeMs = 0;

      const sample = this.track.getClosestSample(r.x, r.z);
      r.trackIndex = sample.index;
      r.trackT = sample.t;
      r.totalProgress = slot.t - 1.0;

      r.model.root.position.set(r.x, r.y, r.z);
      r.model.root.rotation.set(0, r.yaw, 0);
      r.model.updateVisuals({
        speedMs: 0,
        steerAngle: 0,
        throttle: 0,
        braking: false,
        boosting: false,
        lateralAccel: 0,
        longitudinalAccel: 0,
        dt: 0.016,
        elapsed: this.elapsed,
      });
    });

    this.raceElapsedMs = 0;
    this.currentLapStartMs = 0;
    this.bestLapMs = null;
    this.topSpeedKmh = 0;
    this.wrongWay = false;
    this.track.setCountdownLights(0);
  }

  public startRace() {
    this.audio.init();
    this.resetGridPositions();
    this.phase = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownBeep = 4;
    this.track.setCountdownLights(1);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.focus();
    this.emitHud();
  }

  public restartRace() {
    this.startRace();
  }

  public returnToMenu() {
    this.phase = 'menu';
    this.resetGridPositions();
    this.audio.updateEngine(0, 0, 0, false, false, 0);
    this.emitHud();
  }

  public togglePause() {
    if (this.isMultiplayer) {
      if (this.phase === 'racing') {
        this.multiplayerPaused = !this.multiplayerPaused;
        if (this.multiplayerPaused) {
          this.audio.updateEngine(0, 0, 0, false, false, 0);
        }
        this.emitHud();
      }
      return;
    }

    if (this.phase === 'racing') {
      this.phase = 'paused';
      this.audio.updateEngine(0, 0, 0, false, false, 0);
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.phase = 'racing';
      this.lastTime = performance.now();
      this.emitHud();
    }
  }

  public setPlayerPaint(paint: CarPaintOption) {
    this.playerPaint = paint;
    if (this.player) {
      this.player.color = paint.hex;
      this.player.model.setPaint(paint);
    }
    this.emitHud();
  }

  public applyTimeOfDay(preset: TimeOfDay) {
    this.timeOfDay = preset;
    if (this.skyRig && this.scene) {
      this.skyRig.applyPreset(preset, this.scene);
      this.track.setTimeOfDay(preset);
    }
  }

  public cycleCamera() {
    const order: CameraMode[] = ['chase', 'hood', 'far'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.emitHud();
  }

  public setTouchInput(partial: Partial<TouchInputState>) {
    Object.assign(this.touchInput, partial);
  }

  public resetCarToTrack() {
    if (this.phase !== 'racing') return;
    const s = this.track.samples[this.player.trackIndex];
    this.player.x = s.point.x;
    this.player.y = s.point.y;
    this.player.z = s.point.z;
    this.player.yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.vy = 0;
    this.player.angVelY = 0;
    this.player.crashPitch = 0;
    this.player.crashRoll = 0;
    this.player.crashFlash = 0;
    this.player.speedMs = 0;
  }

  private normalizeKey(e: KeyboardEvent): string {
    const k = e.key ? e.key.toLowerCase() : '';
    if (e.code === 'KeyW' || k === 'w') return 'KeyW';
    if (e.code === 'KeyS' || k === 's') return 'KeyS';
    if (e.code === 'KeyA' || k === 'a') return 'KeyA';
    if (e.code === 'KeyD' || k === 'd') return 'KeyD';
    if (e.code === 'KeyC' || k === 'c') return 'KeyC';
    if (e.code === 'KeyR' || k === 'r') return 'KeyR';
    if (e.code === 'KeyP' || k === 'p') return 'KeyP';
    if (e.code === 'ArrowUp' || e.key === 'ArrowUp') return 'ArrowUp';
    if (e.code === 'ArrowDown' || e.key === 'ArrowDown') return 'ArrowDown';
    if (e.code === 'ArrowLeft' || e.key === 'ArrowLeft') return 'ArrowLeft';
    if (e.code === 'ArrowRight' || e.key === 'ArrowRight') return 'ArrowRight';
    if (e.code === 'Space' || e.key === ' ') return 'Space';
    return e.code || e.key;
  }

  private handleCanvasPointerDown = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    window.focus();
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    const code = this.normalizeKey(e);
    if (
      (this.phase === 'racing' || this.phase === 'countdown') &&
      (code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space')
    ) {
      e.preventDefault();
    }

    if (e.metaKey || e.ctrlKey) {
      // Avoid trapping keys when OS shortcut modifiers (e.g., Cmd+W) swallow keyup
      return;
    }

    this.keys.add(code);
    if (!e.repeat) {
      if (code === 'KeyC' && (this.phase === 'racing' || this.phase === 'countdown')) {
        this.cycleCamera();
      } else if (code === 'KeyR' && this.phase === 'racing') {
        this.resetCarToTrack();
      } else if ((code === 'Escape' || code === 'KeyP') && (this.phase === 'racing' || this.phase === 'paused')) {
        this.togglePause();
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    const code = this.normalizeKey(e);
    this.keys.delete(code);
    if (e.code) this.keys.delete(e.code);
  };

  private handleVisibilityChange = () => {
    if (document.hidden) {
      this.handleWindowBlur();
    }
  };

  private handleWindowBlur = () => {
    this.keys.clear();
    this.touchInput.left = false;
    this.touchInput.right = false;
    this.touchInput.throttle = false;
    this.touchInput.brake = false;
    this.touchInput.boost = false;
    this.audio.updateEngine(0, 0, 0, false, false, 0);
  };

  private handleResize = () => {
    if (this.disposed || !this.renderer) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.track?.updateReflectorSize(width, height);
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
  };

  private handleContextRestored = () => {
    this.lastTime = performance.now();
    this.tick();
  };

  private tick = () => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    this.skyRig.updateTime(this.elapsed);
    this.track.updateAnimation(this.elapsed);

    if (this.phase === 'countdown') {
      this.updateCountdown(dt);
    } else if (this.phase === 'racing') {
      if (!this.isMultiplayer) {
        this.raceElapsedMs += dt * 1000;
      }
      this.updateRacers(dt);
      this.resolveCarCollisions();
    }

    if (this.isMultiplayer && this.multiplayerClient && (this.phase === 'racing' || this.phase === 'countdown')) {
      this.telemetryAccum += dt;
      if (this.telemetryAccum >= 0.033) {
        this.telemetryAccum = 0;
        this.sendLocalTelemetry();
      }
    }

    if (this.player && Math.random() < 0.16) {
      this.particles.emitCyberMote(
        this.player.x + (Math.random() - 0.5) * 24,
        this.player.y + 1.8 + Math.random() * 7,
        this.player.z + (Math.random() - 0.5) * 24
      );
    }

    this.particles.update(dt);
    this.updateCamera(dt);
    this.updateSunShadowTarget();

    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateCountdown(dt: number) {
    this.countdownTimer -= dt;
    const ceilVal = Math.max(0, Math.ceil(this.countdownTimer));

    if (ceilVal < this.lastCountdownBeep && ceilVal >= 0) {
      this.lastCountdownBeep = ceilVal;
      if (ceilVal === 3) this.track.setCountdownLights(1);
      else if (ceilVal === 2) this.track.setCountdownLights(2);
      else if (ceilVal === 1) this.track.setCountdownLights(3);
      else if (ceilVal === 0) this.track.setCountdownLights(4);
      this.audio.playCountdownBeep(ceilVal === 0);
    }

    const throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.throttle ? 1 : 0;
    this.audio.updateEngine(0.18 + throttle * 0.48, throttle, 0, false, throttle > 0, 0);

    if (this.countdownTimer <= 0) {
      if (this.isMultiplayer) {
        // Server triggers authoritative race start via room:state
        this.countdownTimer = 0;
      } else {
        this.phase = 'racing';
        this.raceElapsedMs = 0;
        this.currentLapStartMs = 0;
        this.emitHud();
      }
    }
  }

  private packNetState(r: RacerEntity): RacerNetState {
    return {
      x: r.x,
      y: r.y,
      z: r.z,
      yaw: r.yaw,
      vx: r.vx,
      vz: r.vz,
      speedMs: r.speedMs,
      steerAngle: r.steerAngle,
      isBoosting: r.isBoosting,
      isDrifting: r.isDrifting,
      crashPitch: r.crashPitch,
      crashRoll: r.crashRoll,
      crashFlash: r.crashFlash,
      trackT: r.trackT,
      lap: r.lap,
      totalProgress: r.totalProgress,
      finished: r.finished,
      finishTimeMs: r.finishTimeMs,
    };
  }

  private sendLocalTelemetry() {
    if (!this.multiplayerClient || !this.player) return;
    const aiStates = this.isMultiplayerHost
      ? this.racers
          .filter((r) => r.controlType === 'ai')
          .map((r) => ({ id: r.id, slotIndex: r.slotIndex, state: this.packNetState(r) }))
      : undefined;
    this.multiplayerClient.sendTelemetry(this.packNetState(this.player), aiStates);
  }

  private updateRacers(dt: number) {
    this.racers.forEach((r) => {
      if (r.controlType === 'player') {
        this.updatePlayerPhysics(r, dt);
        this.updateTrackProgressAndBarriers(r, dt);
      } else if (r.controlType === 'remote' || (this.isMultiplayer && !this.isMultiplayerHost && r.controlType === 'ai')) {
        this.updateRemotePhysics(r, dt);
      } else {
        this.updateAiPhysics(r, dt);
        this.updateTrackProgressAndBarriers(r, dt);
      }
    });
  }

  private updateRemotePhysics(r: RacerEntity, dt: number) {
    if (!r.hasNetUpdate) {
      r.model.updateVisuals({
        speedMs: 0,
        steerAngle: 0,
        throttle: 0,
        braking: false,
        boosting: false,
        lateralAccel: 0,
        longitudinalAccel: 0,
        dt,
        elapsed: this.elapsed,
      });
      return;
    }

    // Gentle dead-reckoning advance + smooth catch-up damping
    r.netTargetX += r.netTargetVx * dt * 0.65;
    r.netTargetZ += r.netTargetVz * dt * 0.65;

    const dist = Math.hypot(r.netTargetX - r.x, r.netTargetZ - r.z);
    if (dist > 18) {
      r.x = r.netTargetX;
      r.y = r.netTargetY;
      r.z = r.netTargetZ;
      r.yaw = r.netTargetYaw;
    } else {
      r.x = THREE.MathUtils.damp(r.x, r.netTargetX, 14, dt);
      r.y = THREE.MathUtils.damp(r.y, r.netTargetY, 14, dt);
      r.z = THREE.MathUtils.damp(r.z, r.netTargetZ, 14, dt);

      let yawDiff = r.netTargetYaw - r.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      r.yaw += yawDiff * (1 - Math.exp(-14 * dt));
    }

    r.vx = r.netTargetVx;
    r.vz = r.netTargetVz;
    r.speedMs = THREE.MathUtils.damp(r.speedMs, r.netTargetSpeedMs, 12, dt);
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, r.netTargetSteer, 12, dt);
    r.isBoosting = r.netTargetBoosting;
    r.isDrifting = r.netTargetDrifting;
    r.crashPitch = THREE.MathUtils.damp(r.crashPitch, r.netTargetCrashPitch, 10, dt);
    r.crashRoll = THREE.MathUtils.damp(r.crashRoll, r.netTargetCrashRoll, 10, dt);
    r.crashFlash = r.netTargetCrashFlash;

    const sample = this.track.getClosestSample(r.x, r.z, r.trackIndex);
    r.trackIndex = sample.index;
    const pitchAngle = Math.asin(THREE.MathUtils.clamp(sample.tangent.y, -0.35, 0.35));
    r.model.root.position.set(r.x, r.y, r.z);
    r.model.root.rotation.order = 'YXZ';
    r.model.root.rotation.y = r.yaw;
    r.model.root.rotation.x = pitchAngle;

    _forwardVec.set(-Math.sin(r.yaw), 0, -Math.cos(r.yaw));
    _rightVec.set(Math.cos(r.yaw), 0, -Math.sin(r.yaw));

    if (r.isDrifting && Math.random() < 0.6) {
      const rearX = r.x - _forwardVec.x * 1.45 + _rightVec.x * (Math.random() > 0.5 ? 0.9 : -0.9);
      const rearZ = r.z - _forwardVec.z * 1.45 + _rightVec.z * (Math.random() > 0.5 ? 0.9 : -0.9);
      this.particles.emitSmoke(rearX, r.y + 0.25, rearZ, -r.vx * 0.1, 1.0, -r.vz * 0.1);
    }
    if (r.isBoosting) {
      for (const side of [-0.38, 0.38]) {
        const exX = r.x - _forwardVec.x * 2.35 + _rightVec.x * side;
        const exZ = r.z - _forwardVec.z * 2.35 + _rightVec.z * side;
        this.particles.emitNitro(exX, r.y + 0.28, exZ, -_forwardVec.x * 8, 0.4, -_forwardVec.z * 8);
      }
    }

    r.model.updateVisuals({
      speedMs: r.speedMs,
      steerAngle: r.steerAngle,
      throttle: r.speedMs > 2 ? 1 : 0,
      braking: false,
      boosting: r.isBoosting,
      lateralAccel: r.steerAngle * r.speedMs * 1.1,
      longitudinalAccel: 0,
      crashPitch: r.crashPitch,
      crashRoll: r.crashRoll,
      crashFlash: r.crashFlash,
      dt,
      elapsed: this.elapsed,
    });
  }

  private updatePlayerPhysics(r: RacerEntity, dt: number) {
    const pausedInputs = this.multiplayerPaused || r.finished;
    const accelInput =
      !pausedInputs && (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.throttle) ? 1 : 0;
    const brakeInput =
      !pausedInputs && (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.brake) ? 1 : 0;
    const leftInput =
      !pausedInputs && (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left) ? 1 : 0;
    const rightInput =
      !pausedInputs && (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right) ? 1 : 0;
    const boostInput =
      !pausedInputs &&
      (this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchInput.boost);

    const steerTarget = leftInput - rightInput;
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, steerTarget, 10, dt);

    const boosting = Boolean(boostInput && r.nitro > 1.5 && accelInput > 0);
    r.isBoosting = boosting;
    if (boosting) {
      r.nitro = Math.max(0, r.nitro - 26 * dt);
    } else {
      r.nitro = Math.min(100, r.nitro + (r.isDrifting ? 14 : 5.5) * dt);
    }

    _forwardVec.set(-Math.sin(r.yaw), 0, -Math.cos(r.yaw));
    _rightVec.set(Math.cos(r.yaw), 0, -Math.sin(r.yaw));

    if (!Number.isFinite(r.vx) || !Number.isFinite(r.vz) || !Number.isFinite(r.yaw)) {
      r.vx = 0;
      r.vz = 0;
      r.angVelY = 0;
      r.yaw = 0;
    }

    const forwardVel = r.vx * _forwardVec.x + r.vz * _forwardVec.z;
    const lateralVel = r.vx * _rightVec.x + r.vz * _rightVec.z;

    const minSteerAuthority = accelInput > 0 || brakeInput > 0 ? 0.35 : 0;
    const speedFactor = Math.max(minSteerAuthority, THREE.MathUtils.clamp(Math.abs(forwardVel) / 12, 0, 1));
    const reverseFlip = forwardVel < -1.0 ? -1 : 1;
    const highSpeedTightness = 1.0 - THREE.MathUtils.clamp(Math.abs(forwardVel) / 130, 0, 0.42);
    const yawRate = r.steerAngle * 2.15 * speedFactor * highSpeedTightness * reverseFlip;
    r.yaw += yawRate * dt;

    _forwardVec.set(-Math.sin(r.yaw), 0, -Math.cos(r.yaw));
    _rightVec.set(Math.cos(r.yaw), 0, -Math.sin(r.yaw));

    const maxSpd = boosting ? NITRO_MAX_SPEED_MS : MAX_SPEED_MS;
    let longAccel = 0;
    if (accelInput > 0) {
      if (forwardVel < -0.5) {
        // Arrest backward slide/rebound immediately when throttle is pressed
        longAccel = 52;
      } else {
        const accelCurve = 1.0 - THREE.MathUtils.clamp(forwardVel / maxSpd, 0, 1) * 0.68;
        longAccel = (boosting ? 46 : 31) * accelCurve;
      }
    } else if (brakeInput > 0) {
      if (forwardVel > 1.5) {
        longAccel = -46;
      } else {
        longAccel = -16;
      }
    } else {
      longAccel = -forwardVel * 0.48;
    }

    const sample = this.track.getClosestSample(r.x, r.z, r.trackIndex);
    const offRoad = sample.distanceFromCenter > this.track.roadHalfWidth + 1.0;
    if (offRoad && Math.abs(forwardVel) > 22) {
      longAccel -= Math.sign(forwardVel) * 14;
    }

    const newForwardVel = THREE.MathUtils.clamp(forwardVel + longAccel * dt, -22, maxSpd);
    const grip = Math.abs(r.steerAngle) > 0.4 && Math.abs(newForwardVel) > 32 ? 4.8 : 7.6;
    const newLateralVel = THREE.MathUtils.damp(lateralVel, 0, grip, dt);

    r.yaw += r.angVelY * dt;
    r.angVelY = THREE.MathUtils.damp(r.angVelY, 0, 5.4, dt);
    r.crashPitch = THREE.MathUtils.damp(r.crashPitch, 0, 9.0, dt);
    r.crashRoll = THREE.MathUtils.damp(r.crashRoll, 0, 9.0, dt);
    r.crashFlash = Math.max(0, r.crashFlash - dt);
    r.impactCooldown = Math.max(0, r.impactCooldown - dt);

    r.vx = _forwardVec.x * newForwardVel + _rightVec.x * newLateralVel;
    r.vz = _forwardVec.z * newForwardVel + _rightVec.z * newLateralVel;
    r.x += r.vx * dt;
    r.z += r.vz * dt;

    r.speedMs = Math.hypot(r.vx, r.vz);
    r.longitudinalAccel = longAccel;
    r.lateralAccel = yawRate * newForwardVel;
    r.isDrifting = Math.abs(newLateralVel) > 4.2 && r.speedMs > 20;

    const kmh = r.speedMs * 3.6;
    if (kmh > this.topSpeedKmh) this.topSpeedKmh = kmh;

    const dotForward = _forwardVec.x * sample.tangent.x + _forwardVec.z * sample.tangent.z;
    this.wrongWay = r.speedMs > 6 && dotForward < -0.35;

    if (r.isDrifting || (offRoad && r.speedMs > 18)) {
      if (Math.random() < 0.75) {
        const rearX = r.x - _forwardVec.x * 1.45 + _rightVec.x * (Math.random() > 0.5 ? 0.9 : -0.9);
        const rearZ = r.z - _forwardVec.z * 1.45 + _rightVec.z * (Math.random() > 0.5 ? 0.9 : -0.9);
        this.particles.emitSmoke(rearX, r.y + 0.25, rearZ, -r.vx * 0.12, 1.1 + Math.random() * 0.6, -r.vz * 0.12);
      }
    }
    if (boosting) {
      for (const side of [-0.38, 0.38]) {
        const exX = r.x - _forwardVec.x * 2.35 + _rightVec.x * side;
        const exZ = r.z - _forwardVec.z * 2.35 + _rightVec.z * side;
        this.particles.emitNitro(exX, r.y + 0.28, exZ, -_forwardVec.x * 8, 0.4, -_forwardVec.z * 8);
      }
    }

    const brakingVis = brakeInput > 0 && forwardVel > 0.5;
    r.model.updateVisuals({
      speedMs: newForwardVel,
      steerAngle: r.steerAngle,
      throttle: accelInput,
      braking: brakingVis,
      boosting,
      lateralAccel: r.lateralAccel,
      longitudinalAccel: r.longitudinalAccel,
      crashPitch: r.crashPitch,
      crashRoll: r.crashRoll,
      crashFlash: r.crashFlash,
      dt,
      elapsed: this.elapsed,
    });

    const { rpmRatio } = this.computeGearAndRpm(kmh);
    const driftAudio = r.isDrifting ? THREE.MathUtils.clamp((Math.abs(newLateralVel) - 3) / 8, 0, 1) : 0;
    this.audio.updateEngine(rpmRatio, accelInput, driftAudio, boosting, true, kmh);
  }

  private updateAiPhysics(r: RacerEntity, dt: number) {
    const sampleCount = this.track.samples.length;
    const curSample = this.track.getClosestSample(r.x, r.z, r.trackIndex);
    const nearSample = this.track.samples[(curSample.index + 8) % sampleCount];
    const midSample = this.track.samples[(curSample.index + 16) % sampleCount];
    const farSample = this.track.samples[(curSample.index + 28) % sampleCount];

    const turnDot = Math.min(nearSample.tangent.dot(midSample.tangent), midSample.tangent.dot(farSample.tangent));
    const cornerSharpness = 1.0 - THREE.MathUtils.clamp(turnDot, 0, 1);

    // Shorter look-ahead on tight alley bends so AIs don't cut inside barriers
    const nearWallDist = this.track.barrierHalfWidth - Math.abs(curSample.signedLateral);
    const wallEmergency = nearWallDist < 2.2;
    const lookAheadOffset = wallEmergency ? 6 : Math.round(12 - cornerSharpness * 5);
    const lookSample = this.track.samples[(curSample.index + lookAheadOffset) % sampleCount];

    const latLimit = Math.max(1.2, this.track.roadHalfWidth - 2.3);
    const weave = Math.sin(this.elapsed * 0.45 + r.aiSkillPhase) * 0.75 * (1 - cornerSharpness * 0.7);
    let targetLat = THREE.MathUtils.clamp(r.aiTargetOffset * (1 - cornerSharpness * 0.45) + weave, -latLimit, latLimit);
    if (wallEmergency) {
      // Pull target toward the safe inner lane away from the nearby barrier
      const wallSign = Math.sign(curSample.signedLateral);
      targetLat = THREE.MathUtils.clamp(targetLat - wallSign * 2.2, -latLimit * 0.75, latLimit * 0.75);
    }

    const targetX = lookSample.point.x + lookSample.right.x * targetLat;
    const targetZ = lookSample.point.z + lookSample.right.z * targetLat;

    const dx = targetX - r.x;
    const dz = targetZ - r.z;
    const desiredYaw = Math.atan2(-dx, -dz);

    let yawDiff = desiredYaw - r.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const prevSpeed = r.speedMs;

    if (r.aiStunTimer > 0) {
      // Preserve crash recoil & spinout momentum briefly before full throttle recovery kicks in
      r.aiStunTimer = Math.max(0, r.aiStunTimer - dt);
      r.steerAngle = THREE.MathUtils.clamp(yawDiff * 1.4, -1, 1);
      r.yaw += THREE.MathUtils.clamp(yawDiff * 2.2, -1.2, 1.2) * dt;
      r.vx = THREE.MathUtils.damp(r.vx, 0, 1.8, dt);
      r.vz = THREE.MathUtils.damp(r.vz, 0, 1.8, dt);
      r.x += r.vx * dt;
      r.z += r.vz * dt;
      r.speedMs = Math.hypot(r.vx, r.vz);
    } else {
      const recoveryBoost = Math.abs(yawDiff) > 0.6 ? 4.8 : 2.8;
      r.steerAngle = THREE.MathUtils.clamp(yawDiff * 2.1, -1, 1);
      r.yaw += THREE.MathUtils.clamp(yawDiff * 5.2, -recoveryBoost, recoveryBoost) * dt;

      const progressGap = this.player.totalProgress - r.totalProgress;
      const rubberBand = THREE.MathUtils.clamp(progressGap * 0.14, -0.05, 0.09);
      const alignFactor = THREE.MathUtils.clamp(Math.cos(yawDiff), 0.16, 1.0);
      const desiredSpeed =
        MAX_SPEED_MS * (r.aiSpeedFactor + rubberBand) * (1.0 - cornerSharpness * 1.1) * alignFactor;
      const minCruise = alignFactor < 0.45 ? 8 : 24;
      const clampedTargetSpeed = THREE.MathUtils.clamp(desiredSpeed, minCruise, MAX_SPEED_MS * 1.01);

      const targetForwardSpeed = THREE.MathUtils.damp(
        prevSpeed,
        clampedTargetSpeed,
        prevSpeed < clampedTargetSpeed ? 2.8 : 4.8,
        dt
      );

      _forwardVec.set(-Math.sin(r.yaw), 0, -Math.cos(r.yaw));
      const desiredVx = _forwardVec.x * targetForwardSpeed;
      const desiredVz = _forwardVec.z * targetForwardSpeed;
      const traction = Math.abs(yawDiff) > 0.7 ? 5.2 : 8.5;
      r.vx = THREE.MathUtils.damp(r.vx, desiredVx, traction, dt);
      r.vz = THREE.MathUtils.damp(r.vz, desiredVz, traction, dt);
      r.x += r.vx * dt;
      r.z += r.vz * dt;
      r.speedMs = Math.hypot(r.vx, r.vz);
    }

    r.yaw += r.angVelY * dt;
    r.angVelY = THREE.MathUtils.damp(r.angVelY, 0, 6.4, dt);
    r.crashPitch = THREE.MathUtils.damp(r.crashPitch, 0, 9.0, dt);
    r.crashRoll = THREE.MathUtils.damp(r.crashRoll, 0, 9.0, dt);
    r.crashFlash = Math.max(0, r.crashFlash - dt);
    r.impactCooldown = Math.max(0, r.impactCooldown - dt);

    // Fail-safe automatic recovery if an AI gets pinned or turned around after a pileup
    const trackForwardSpeed = r.vx * curSample.tangent.x + r.vz * curSample.tangent.z;
    if (trackForwardSpeed < 7.5 || (Math.abs(yawDiff) > 1.75 && r.speedMs < 15)) {
      r.aiStuckTimer += dt;
      if (r.aiStuckTimer > 0.95) {
        const recSample = this.track.samples[(curSample.index + 2) % sampleCount];
        let safeLat = THREE.MathUtils.clamp(r.aiTargetOffset, -1.8, 1.8);
        const distToPlayer = Math.hypot(
          recSample.point.x + recSample.right.x * safeLat - this.player.x,
          recSample.point.z + recSample.right.z * safeLat - this.player.z
        );
        if (distToPlayer < 4.0) {
          safeLat = -safeLat;
        }
        r.x = recSample.point.x + recSample.right.x * safeLat;
        r.y = recSample.point.y;
        r.z = recSample.point.z + recSample.right.z * safeLat;
        r.yaw = Math.atan2(-recSample.tangent.x, -recSample.tangent.z);
        r.vx = recSample.tangent.x * 18;
        r.vz = recSample.tangent.z * 18;
        r.vy = 0;
        r.angVelY = 0;
        r.crashPitch = 0;
        r.crashRoll = 0;
        r.speedMs = 18;
        r.aiStuckTimer = 0;
        r.aiStunTimer = 0;
      }
    } else {
      r.aiStuckTimer = Math.max(0, r.aiStuckTimer - dt * 2.5);
    }

    r.longitudinalAccel = (r.speedMs - prevSpeed) / Math.max(dt, 0.001);
    r.lateralAccel = r.steerAngle * r.speedMs * 1.3;

    r.model.updateVisuals({
      speedMs: r.speedMs,
      steerAngle: r.steerAngle,
      throttle: r.aiStunTimer > 0 ? 0 : 1,
      braking: r.longitudinalAccel < -6,
      boosting: false,
      lateralAccel: r.lateralAccel,
      longitudinalAccel: r.longitudinalAccel,
      crashPitch: r.crashPitch,
      crashRoll: r.crashRoll,
      crashFlash: r.crashFlash,
      dt,
      elapsed: this.elapsed,
    });
  }

  private updateTrackProgressAndBarriers(r: RacerEntity, dt: number) {
    const prevT = r.trackT;
    const sample = this.track.getClosestSample(r.x, r.z, r.trackIndex);
    r.trackIndex = sample.index;
    r.trackT = sample.t;

    // Suspension hop & ground-landing physics
    r.vy -= 26 * dt;
    r.y += r.vy * dt;
    if (r.y <= sample.point.y) {
      if (r.vy < -2.8 && r.isPlayer) {
        this.camShake = Math.max(this.camShake, Math.min(0.32, Math.abs(r.vy) * 0.04));
        this.audio.playCrash(0.28);
      }
      r.y = sample.point.y;
      r.vy = r.vy < -3.2 ? -r.vy * 0.25 : 0;
    }

    const maxLateral = this.track.barrierHalfWidth - 1.15;
    if (Math.abs(sample.signedLateral) > maxLateral) {
      const sign: -1 | 1 = sample.signedLateral > 0 ? 1 : -1;
      const clampedLat = sign * maxLateral;
      r.x = sample.point.x + sample.right.x * clampedLat;
      r.z = sample.point.z + sample.right.z * clampedLat;

      const outwardVel = r.vx * sample.right.x + r.vz * sample.right.z;
      const impactVel = outwardVel * sign;
      const speedBefore = Math.hypot(r.vx, r.vz);

      if (impactVel > 0.6) {
        const isHeavy = impactVel >= 7.5;
        const angleRatio = THREE.MathUtils.clamp(impactVel / Math.max(speedBefore, 1), 0, 1);
        const restitution = isHeavy ? 1.38 + Math.min(impactVel / 65, 0.24) : 1.18;
        const scrub = isHeavy ? THREE.MathUtils.lerp(0.86, 0.44, angleRatio) : 0.96;

        r.vx -= sample.right.x * outwardVel * restitution;
        r.vz -= sample.right.z * outwardVel * restitution;
        r.vx *= scrub;
        r.vz *= scrub;
        r.speedMs = Math.hypot(r.vx, r.vz);

        const intensity = THREE.MathUtils.clamp(impactVel / 24, 0.2, 1.0);
        this.track.notifyWallImpact(sample.index, sign, intensity);

        const wallX = r.x + sample.right.x * sign * 0.92;
        const wallZ = r.z + sample.right.z * sign * 0.92;

        if (isHeavy) {
          // Deflect nose AWAY from the wall (+sign turns left away from right wall, -sign turns right away from left wall)
          const alignRight = Math.cos(r.yaw) * sample.right.x - Math.sin(r.yaw) * sample.right.z;
          const torqueDir = alignRight >= 0 ? sign : -sign;
          const maxSpin = r.isPlayer ? 3.4 : 2.3;
          r.angVelY += torqueDir * THREE.MathUtils.clamp(impactVel * 0.1, 0.55, maxSpin);
          r.vy = Math.max(r.vy, THREE.MathUtils.clamp(impactVel * 0.13, 1.1, 3.4));
          r.crashRoll += -sign * THREE.MathUtils.clamp(impactVel * 0.012, 0.08, 0.26);
          r.crashPitch += THREE.MathUtils.clamp(impactVel * 0.009, 0.06, 0.22);
          r.crashFlash = 0.35;
          if (!r.isPlayer) {
            r.aiStunTimer = Math.max(r.aiStunTimer, 0.22);
          }

          if (r.isPlayer && r.impactCooldown <= 0) {
            const severity = THREE.MathUtils.clamp(impactVel / 32, 0.28, 1.0);
            this.camShake = Math.max(this.camShake, 0.2 + severity * 0.56);
            this.camFov -= severity * 6.5;
            this.audio.playCrash(severity);
            r.impactCooldown = 0.14;
          }

          const sparkCount = Math.min(18, 8 + Math.floor(impactVel * 0.4));
          for (let i = 0; i < sparkCount; i++) {
            this.particles.emitSpark(
              wallX,
              r.y + 0.45 + Math.random() * 0.35,
              wallZ,
              (Math.random() - 0.5) * 14 - sample.right.x * sign * (3 + Math.random() * 6),
              2.5 + Math.random() * 6.5,
              (Math.random() - 0.5) * 14 - sample.right.z * sign * (3 + Math.random() * 6)
            );
          }
          for (let i = 0; i < 4; i++) {
            this.particles.emitDebris(
              wallX,
              r.y + 0.55,
              wallZ,
              (Math.random() - 0.5) * 10 - sample.right.x * sign * 5,
              3.5 + Math.random() * 5.5,
              (Math.random() - 0.5) * 10 - sample.right.z * sign * 5,
              i % 2 === 0
            );
          }
          this.particles.emitSmoke(wallX, r.y + 0.4, wallZ, -sample.right.x * sign * 2, 1.4, -sample.right.z * sign * 2);
        } else {
          // Wall grind / glancing scrape — nudge nose gently back into the lane
          const alignRight = Math.cos(r.yaw) * sample.right.x - Math.sin(r.yaw) * sample.right.z;
          const torqueDir = alignRight >= 0 ? sign : -sign;
          r.angVelY += torqueDir * 0.24;
          if (r.isPlayer) {
            this.camShake = Math.max(this.camShake, 0.08);
            this.audio.playScrape(THREE.MathUtils.clamp(speedBefore / 45, 0.25, 0.9));
          }
          for (let i = 0; i < 4; i++) {
            this.particles.emitSpark(
              wallX,
              r.y + 0.42,
              wallZ,
              (Math.random() - 0.5) * 7,
              2 + Math.random() * 3.5,
              (Math.random() - 0.5) * 7
            );
          }
        }
      } else if (speedBefore > 12) {
        // Continuous scraping sparks while pressed flush against guardrail/blockade at speed
        if (Math.random() < 0.65) {
          this.particles.emitSpark(
            r.x + sample.right.x * sign * 0.9,
            r.y + 0.38,
            r.z + sample.right.z * sign * 0.9,
            -r.vx * 0.15 + (Math.random() - 0.5) * 4,
            1.6 + Math.random() * 2.5,
            -r.vz * 0.15 + (Math.random() - 0.5) * 4
          );
        }
        if (r.isPlayer) {
          this.audio.playScrape(THREE.MathUtils.clamp(speedBefore / 50, 0.2, 0.7));
        }
      } else if (r.isPlayer && speedBefore > 0.1) {
        // Prevent deadlocking nose-first into a wall at low speed: slide nose smoothly along the lane
        const alignRight = Math.cos(r.yaw) * sample.right.x - Math.sin(r.yaw) * sample.right.z;
        const torqueDir = alignRight >= 0 ? sign : -sign;
        r.yaw += torqueDir * 1.4 * dt;
        r.x -= sample.right.x * sign * 0.04;
        r.z -= sample.right.z * sign * 0.04;
      }
    }

    const deltaT = r.trackT - prevT;
    if (deltaT < -0.5) {
      if (r.totalProgress < 0) {
        r.totalProgress = r.trackT;
        r.lap = 1;
      } else {
        if (r.isPlayer && !r.finished) {
          const lapDuration = this.raceElapsedMs - this.currentLapStartMs;
          if (lapDuration > 4000 && (this.bestLapMs === null || lapDuration < this.bestLapMs)) {
            this.bestLapMs = lapDuration;
          }
          this.currentLapStartMs = this.raceElapsedMs;
        }
        r.lap += 1;
        r.totalProgress = r.lap - 1 + r.trackT;

        if (r.lap > TOTAL_LAPS && !r.finished) {
          r.finished = true;
          r.finishTimeMs = this.raceElapsedMs;
          if (r.isPlayer) {
            this.audio.playLapChime(true);
            this.phase = 'finished';
            this.audio.updateEngine(0, 0, 0, false, false, 0);
            if (this.isMultiplayer) {
              this.sendLocalTelemetry();
            }
            this.emitHud();
          }
        } else if (r.isPlayer) {
          this.audio.playLapChime(false);
        }
      }
    } else if (deltaT > 0.5) {
      r.lap = Math.max(1, r.lap - 1);
      r.totalProgress -= 1.0 - deltaT;
    } else {
      if (r.totalProgress < 0) {
        r.totalProgress = r.trackT - 1.0;
      } else {
        r.totalProgress = r.lap - 1 + r.trackT;
      }
    }

    const pitchAngle = Math.asin(THREE.MathUtils.clamp(sample.tangent.y, -0.35, 0.35));
    r.model.root.position.set(r.x, r.y, r.z);
    r.model.root.rotation.order = 'YXZ';
    r.model.root.rotation.y = r.yaw;
    r.model.root.rotation.x = pitchAngle;
  }

  private resolveCarCollisions() {
    // Dual-circle front/rear axle hull collision for realistic rear-ends, side-swipes & PIT maneuvers
    const axleOffset = 1.15;
    const minDist = 2.06;

    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i];
        const b = this.racers[j];

        // Non-host clients only resolve collisions involving the local player
        if (this.isMultiplayer && !this.isMultiplayerHost && a.controlType !== 'player' && b.controlType !== 'player') {
          continue;
        }
        // Two remote human cars resolve collisions on their own clients
        if (a.controlType === 'remote' && b.controlType === 'remote') {
          continue;
        }

        const fax = -Math.sin(a.yaw);
        const faz = -Math.cos(a.yaw);
        const fbx = -Math.sin(b.yaw);
        const fbz = -Math.cos(b.yaw);

        let bestDist = Infinity;
        let bestNx = 0;
        let bestNz = 0;
        let bestCx = 0;
        let bestCy = 0;
        let bestCz = 0;

        for (const sa of [-axleOffset, axleOffset]) {
          const pax = a.x + fax * sa;
          const paz = a.z + faz * sa;
          for (const sb of [-axleOffset, axleOffset]) {
            const pbx = b.x + fbx * sb;
            const pbz = b.z + fbz * sb;
            const dx = pbx - pax;
            const dz = pbz - paz;
            const dist = Math.hypot(dx, dz);
            if (dist < bestDist && dist > 0.001) {
              bestDist = dist;
              bestNx = dx / dist;
              bestNz = dz / dist;
              bestCx = (pax + pbx) * 0.5;
              bestCy = (a.y + b.y) * 0.5 + 0.55;
              bestCz = (paz + pbz) * 0.5;
            }
          }
        }

        if (bestDist < minDist) {
          const aSim = a.controlType !== 'remote';
          const bSim = b.controlType !== 'remote';
          const overlap = minDist - bestDist;
          if (aSim && bSim) {
            a.x -= bestNx * overlap * 0.54;
            a.z -= bestNz * overlap * 0.54;
            b.x += bestNx * overlap * 0.54;
            b.z += bestNz * overlap * 0.54;
          } else if (aSim) {
            a.x -= bestNx * overlap;
            a.z -= bestNz * overlap;
          } else if (bSim) {
            b.x += bestNx * overlap;
            b.z += bestNz * overlap;
          }

          const relVx = b.vx - a.vx;
          const relVz = b.vz - a.vz;
          const sepVel = relVx * bestNx + relVz * bestNz;

          if (sepVel < 0) {
            const impactSpd = -sepVel;
            const impulse = impactSpd * 0.78;
            if (aSim) {
              a.vx -= bestNx * impulse;
              a.vz -= bestNz * impulse;
            }
            if (bSim) {
              b.vx += bestNx * impulse;
              b.vz += bestNz * impulse;
            }

            // Angular torque around +Y: (r x F)_y = r_z * F_x - r_x * F_z
            const rax = bestCx - a.x;
            const raz = bestCz - a.z;
            const rbx = bestCx - b.x;
            const rbz = bestCz - b.z;
            const torqueA = THREE.MathUtils.clamp((raz * (-bestNx * impulse) - rax * (-bestNz * impulse)) * 0.13, -2.5, 2.5);
            const torqueB = THREE.MathUtils.clamp((rbz * (bestNx * impulse) - rbx * (bestNz * impulse)) * 0.13, -2.5, 2.5);
            if (aSim) a.angVelY += torqueA;
            if (bSim) b.angVelY += torqueB;

            if (this.isMultiplayer && this.multiplayerClient) {
              if (a.isPlayer && b.controlType === 'remote') {
                this.multiplayerClient.sendImpact(b.id, bestNx * impulse, bestNz * impulse, torqueB, impactSpd);
              } else if (b.isPlayer && a.controlType === 'remote') {
                this.multiplayerClient.sendImpact(a.id, -bestNx * impulse, -bestNz * impulse, torqueA, impactSpd);
              }
            }

            if (impactSpd > 6.5) {
              if (a.controlType === 'ai') a.aiStunTimer = Math.max(a.aiStunTimer, 0.22);
              if (b.controlType === 'ai') b.aiStunTimer = Math.max(b.aiStunTimer, 0.22);
            }

            if (impactSpd > 5.0) {
              const hop = THREE.MathUtils.clamp(impactSpd * 0.09, 0.7, 2.6);
              a.vy = Math.max(a.vy, hop * 0.75);
              b.vy = Math.max(b.vy, hop);
              a.crashPitch += THREE.MathUtils.clamp(impactSpd * 0.008, 0.04, 0.18);
              b.crashPitch -= THREE.MathUtils.clamp(impactSpd * 0.008, 0.04, 0.18);
              a.crashFlash = 0.25;
              b.crashFlash = 0.25;
            }

            if ((a.isPlayer || b.isPlayer) && impactSpd > 2.5) {
              const severity = THREE.MathUtils.clamp(impactSpd / 28, 0.22, 1.0);
              this.camShake = Math.max(this.camShake, 0.14 + severity * 0.48);
              this.camFov -= severity * 4.5;
              this.audio.playCrash(severity);
            }

            const count = impactSpd > 8 ? 10 : 4;
            for (let s = 0; s < count; s++) {
              this.particles.emitSpark(
                bestCx,
                bestCy,
                bestCz,
                (Math.random() - 0.5) * 11,
                2.5 + Math.random() * 4.5,
                (Math.random() - 0.5) * 11
              );
            }
            if (impactSpd > 9) {
              this.particles.emitDebris(
                bestCx,
                bestCy,
                bestCz,
                (Math.random() - 0.5) * 9,
                3.5 + Math.random() * 4,
                (Math.random() - 0.5) * 9,
                false
              );
              this.particles.emitSmoke(bestCx, bestCy, bestCz, 0, 1.2, 0);
            }
          }
        }
      }
    }
  }

  private updateCamera(dt: number) {
    if (!this.player) return;
    const p = this.player;
    _forwardVec.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    _rightVec.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));

    if (this.phase === 'menu' || this.phase === 'finished') {
      const angle = this.elapsed * 0.26 + 0.45;
      const radius = 4.65;
      _camTargetPos.set(
        p.x + Math.sin(angle) * radius * 0.55,
        p.y + 1.95 + Math.sin(this.elapsed * 0.4) * 0.18,
        p.z + Math.cos(angle) * radius
      );
      _camLookTarget.set(p.x, p.y + 0.85, p.z);
      this.camPos.lerp(_camTargetPos, 1 - Math.exp(-4.5 * dt));
      this.camLook.lerp(_camLookTarget, 1 - Math.exp(-6.0 * dt));
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.camFov = THREE.MathUtils.damp(this.camFov, 52, 5, dt);
      if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
        this.camera.fov = this.camFov;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (this.cameraMode === 'hood') {
      _camTargetPos.set(
        p.x - _forwardVec.x * 0.25,
        p.y + 1.38,
        p.z - _forwardVec.z * 0.25
      );
      _camLookTarget.set(
        p.x + _forwardVec.x * 24,
        p.y + 1.15,
        p.z + _forwardVec.z * 24
      );
      this.camPos.copy(_camTargetPos);
      this.camLook.lerp(_camLookTarget, 1 - Math.exp(-18 * dt));
    } else {
      const dist = this.cameraMode === 'far' ? 10.2 : 7.0;
      const height = this.cameraMode === 'far' ? 3.8 : 2.65;
      const lateralLag = THREE.MathUtils.clamp(-p.steerAngle * 0.7, -0.8, 0.8);

      _camTargetPos.set(
        p.x - _forwardVec.x * dist + _rightVec.x * lateralLag,
        p.y + height,
        p.z - _forwardVec.z * dist + _rightVec.z * lateralLag
      );
      _camLookTarget.set(
        p.x + _forwardVec.x * 8.0,
        p.y + 1.1,
        p.z + _forwardVec.z * 8.0
      );

      this.camPos.lerp(_camTargetPos, 1 - Math.exp(-11 * dt));
      this.camLook.lerp(_camLookTarget, 1 - Math.exp(-14 * dt));
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.camShake > 0.005) {
      shakeX = (Math.random() - 0.5) * this.camShake;
      shakeY = (Math.random() - 0.5) * this.camShake;
      this.camShake = THREE.MathUtils.damp(this.camShake, 0, 12, dt);
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);

    const speedNorm = THREE.MathUtils.clamp(p.speedMs / NITRO_MAX_SPEED_MS, 0, 1);
    const targetFov = 58 + speedNorm * 16 + (p.isBoosting ? 5 : 0);
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 7, dt);
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private updateSunShadowTarget() {
    if (!this.player || !this.skyRig) return;
    const sun = this.skyRig.sunLight;
    this.sunDirScratch.copy(sun.position).sub(sun.target.position).normalize();
    sun.target.position.set(this.player.x, this.player.y, this.player.z);
    sun.position.copy(sun.target.position).addScaledVector(this.sunDirScratch, 110);

    if (this.track && this.neonLightCyan && this.neonLightWarm) {
      const count = this.track.samples.length;
      const idxA = (this.player.trackIndex + 8) % count;
      const idxB = (this.player.trackIndex + 16) % count;
      const sA = this.track.samples[idxA];
      const sB = this.track.samples[idxB];
      this.neonLightCyan.position.set(
        sA.point.x + sA.right.x * 5.2,
        4.6,
        sA.point.z + sA.right.z * 5.2
      );
      this.neonLightWarm.position.set(
        sB.point.x - sB.right.x * 5.2,
        4.2,
        sB.point.z - sB.right.z * 5.2
      );
    }
  }

  private computeGearAndRpm(speedKmh: number): { gear: number; rpmRatio: number } {
    if (speedKmh < 2) return { gear: 1, rpmRatio: 0.14 };
    const thresholds = [0, 48, 92, 138, 186, 236, 320];
    let gear = 1;
    for (let i = 1; i < thresholds.length; i++) {
      if (speedKmh >= thresholds[i]) gear = Math.min(6, i + 1);
    }
    const low = thresholds[gear - 1];
    const high = thresholds[gear];
    const ratio = THREE.MathUtils.clamp((speedKmh - low) / (high - low), 0.2, 1.0);
    return { gear, rpmRatio: ratio };
  }

  private emitHud() {
    if (this.webglUnavailable) {
      this.onHudUpdate({
        phase: this.phase,
        countdownValue: 3,
        speedKmh: 0,
        rpmRatio: 0,
        gear: 1,
        nitro: 100,
        isBoosting: false,
        isDrifting: false,
        lap: 1,
        totalLaps: TOTAL_LAPS,
        position: 1,
        totalRacers: 4,
        currentLapMs: 0,
        bestLapMs: null,
        totalRaceMs: 0,
        topSpeedKmh: 0,
        cameraMode: this.cameraMode,
        wrongWay: false,
        racers: [],
        trackPathSvg: [],
        webglUnavailable: true,
        carModelLabel: this.carModelLabel,
        carLoadError: this.carLoadError,
      });
      return;
    }

    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });

    const telemetryList: RacerTelemetry[] = sorted.map((r, idx) => ({
      id: r.id,
      name: r.name,
      isPlayer: r.isPlayer,
      color: r.color,
      x: r.x,
      z: r.z,
      trackT: r.trackT,
      lap: Math.min(r.lap, TOTAL_LAPS),
      totalProgress: r.totalProgress,
      position: idx + 1,
      finished: r.finished,
      finishTimeMs: r.finishTimeMs,
    }));

    const playerRank = telemetryList.find((t) => t.isPlayer)?.position ?? 1;
    const speedKmh = Math.round(this.player.speedMs * 3.6);
    const { gear, rpmRatio } = this.computeGearAndRpm(speedKmh);

    const effectivePhase: GamePhase =
      this.isMultiplayer && this.multiplayerPaused && this.phase === 'racing' ? 'paused' : this.phase;

    this.onHudUpdate({
      phase: effectivePhase,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      speedKmh,
      rpmRatio,
      gear,
      nitro: Math.round(this.player.nitro),
      isBoosting: this.player.isBoosting,
      isDrifting: this.player.isDrifting,
      lap: Math.min(this.player.lap, TOTAL_LAPS),
      totalLaps: TOTAL_LAPS,
      position: playerRank,
      totalRacers: this.racers.length,
      currentLapMs: Math.max(0, this.raceElapsedMs - this.currentLapStartMs),
      bestLapMs: this.bestLapMs,
      totalRaceMs: this.raceElapsedMs,
      topSpeedKmh: Math.round(this.topSpeedKmh),
      cameraMode: this.cameraMode,
      wrongWay: this.wrongWay,
      racers: telemetryList,
      trackPathSvg: this.track.svgPathPoints,
      webglUnavailable: false,
      carModelLabel: this.carModelLabel,
      carLoadError: this.carLoadError,
    });
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown, { capture: true });
    window.removeEventListener('keyup', this.handleKeyUp, { capture: true });
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    if (this.renderer) {
      const canvas = this.renderer.domElement;
      canvas.removeEventListener('pointerdown', this.handleCanvasPointerDown);
      canvas.removeEventListener('webglcontextlost', this.handleContextLost);
      canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    }

    this.audio.dispose();
    this.racers.forEach((r) => r.model.dispose());
    this.particles?.dispose();
    this.track?.dispose();
    this.skyRig?.dispose();
    this.textures?.dispose();
    this.renderer?.dispose();

    if (this.renderer?.domElement?.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
