export class RaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private osc1Gain: GainNode | null = null;
  private osc2Gain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private muted = false;
  private initialized = false;

  public init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.24;
      master.connect(ctx.destination);
      this.masterGain = master;

      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 180;
      engineFilter.Q.value = 1.4;

      const engineGain = ctx.createGain();
      engineGain.gain.value = 0.0;

      // Smooth triangle sub + softened sawtooth harmonic (never harsh buzz)
      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.value = 52;
      const osc1Gain = ctx.createGain();
      osc1Gain.gain.value = 0.75;

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 104;
      const osc2Gain = ctx.createGain();
      osc2Gain.gain.value = 0.28;

      osc1.connect(osc1Gain);
      osc2.connect(osc2Gain);
      osc1Gain.connect(engineFilter);
      osc2Gain.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);

      osc1.start();
      osc2.start();

      // Filtered noise for tire drift screech & nitro boost
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuffer;
      screechSrc.loop = true;
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1650;
      screechFilter.Q.value = 6.0;
      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();

      const nitroSrc = ctx.createBufferSource();
      nitroSrc.buffer = noiseBuffer;
      nitroSrc.loop = true;
      const nitroFilter = ctx.createBiquadFilter();
      nitroFilter.type = 'bandpass';
      nitroFilter.frequency.value = 480;
      nitroFilter.Q.value = 1.4;
      const nitroGain = ctx.createGain();
      nitroGain.gain.value = 0;
      nitroSrc.connect(nitroFilter);
      nitroFilter.connect(nitroGain);
      nitroGain.connect(master);
      nitroSrc.start();

      this.osc1 = osc1;
      this.osc2 = osc2;
      this.osc1Gain = osc1Gain;
      this.osc2Gain = osc2Gain;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;
      this.screechGain = screechGain;
      this.nitroGain = nitroGain;
      this.initialized = true;
    } catch {
      // Ignore Web Audio restriction errors
    }
  }

  public setMuted(mute: boolean) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.24, this.ctx.currentTime, 0.04);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateEngine(
    rpmRatio: number,
    throttle: number,
    driftIntensity: number,
    boosting: boolean,
    active: boolean,
    speedKmh = 0
  ) {
    if (!this.initialized || !this.ctx || !this.osc1 || !this.osc2 || !this.engineFilter || !this.engineGain) return;
    const now = this.ctx.currentTime;

    // Fade completely silent when inactive or parked off-throttle
    if (!active || (throttle <= 0 && speedKmh < 2.5)) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, now, 0.06);
      this.nitroGain?.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const baseFreq = 44 + rpmRatio * 128 + (boosting ? 22 : 0);
    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.03);
    this.osc2.frequency.setTargetAtTime(baseFreq * 1.98, now, 0.03);

    if (throttle > 0) {
      this.engineFilter.frequency.setTargetAtTime(190 + rpmRatio * 620 + throttle * 240, now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.055 + throttle * 0.075 + rpmRatio * 0.035, now, 0.05);
    } else {
      // Soft quiet coasting purr when off the throttle
      const coastFactor = Math.min(speedKmh / 140, 1);
      this.engineFilter.frequency.setTargetAtTime(140 + coastFactor * 160, now, 0.07);
      this.engineGain.gain.setTargetAtTime(0.02 * coastFactor, now, 0.08);
    }

    this.screechGain?.gain.setTargetAtTime(Math.min(driftIntensity * 0.16, 0.14), now, 0.04);
    this.nitroGain?.gain.setTargetAtTime(boosting ? 0.18 : 0, now, 0.05);
  }

  public playTone(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.2) {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playCountdownBeep(isGo: boolean) {
    this.playTone(isGo ? 880 : 440, isGo ? 0.34 : 0.14, 'triangle', isGo ? 0.24 : 0.18);
  }

  public playLapChime(isFinish: boolean) {
    if (isFinish) {
      this.playTone(523.25, 0.14, 'triangle', 0.22);
      setTimeout(() => this.playTone(659.25, 0.14, 'triangle', 0.22), 110);
      setTimeout(() => this.playTone(783.99, 0.32, 'triangle', 0.24), 220);
    } else {
      this.playTone(587.33, 0.12, 'sine', 0.18);
      setTimeout(() => this.playTone(880, 0.22, 'sine', 0.2), 100);
    }
  }

  private lastScrapeTime = 0;

  public playCrash(severity = 0.6) {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1.0, severity));

    // 1. Sub-bass chassis thud
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(115 + clamped * 45, now);
    subOsc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    subGain.gain.setValueAtTime(0.32 * clamped, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    subOsc.connect(subGain);
    subGain.connect(this.masterGain);
    subOsc.start(now);
    subOsc.stop(now + 0.26);

    // 2. Band-passed metallic crunch noise burst
    const dur = 0.16 + clamped * 0.16;
    const bufLen = Math.floor(this.ctx.sampleRate * dur);
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.35));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620 + clamped * 550, now);
    filter.Q.value = 1.1;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.28 * clamped, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.masterGain);
    src.start(now);
  }

  public playScrape(intensity = 0.5) {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastScrapeTime < 0.085) return;
    this.lastScrapeTime = now;
    const clamped = Math.max(0.1, Math.min(1.0, intensity));
    this.playTone(340 + Math.random() * 220, 0.06, 'sawtooth', 0.065 * clamped);
  }

  public playImpact() {
    this.playCrash(0.55);
  }

  public dispose() {
    try {
      this.osc1?.stop();
      this.osc2?.stop();
      this.osc1Gain?.disconnect();
      this.osc2Gain?.disconnect();
      if (this.ctx && this.ctx.state !== 'closed') {
        void this.ctx.close();
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}
