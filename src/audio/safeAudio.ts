/**
 * Hyper-Realistic Mechanical Safe Acoustic Engine (Procedural Web Audio API)
 *
 * Models physical steel safe acoustics without external audio files:
 *  - Procedural Steel Cavity Convolver (damped 340/690/1180/2340Hz box modes, 145ms tail)
 *  - Pawl & serrated gear wheel ticks with organic micro-jitter + brass fly-wheel reversal pickup
 *  - Two-stage brass fence & heavy steel lever gate drops across 3 wheel depths
 *  - 3-stage unlock sequence: relocker snap -> staggered solid steel bolts -> air-seal hinge swing
 *  - Heavy 52Hz steel door slam + compression + 3-bolt deadbolt engagement
 *  - Locked deadbolt rattle & weighted Night-Drop steel chute clatter
 */
export class SafeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public enabled = true;
  public volume = 0.88;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      // Master compressor to keep physical transients punchy yet clean
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.14;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.86;

      this.wetGain = this.ctx.createGain();
      this.wetGain.gain.value = 0.34;

      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.buildSteelCavityIR(this.ctx);

      this.dryGain.connect(comp);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(comp);
      comp.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.buildNoiseBuffer(this.ctx, 1.2);
    }

    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.015);
    }
    return this.ctx;
  }

  public configure(enabled: boolean, volume: number) {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.015);
    }
  }

  /** Synthesize a damped hollow steel door cavity impulse response (145ms). */
  private buildSteelCavityIR(ctx: AudioContext): AudioBuffer {
    const duration = 0.145;
    const len = Math.floor(ctx.sampleRate * duration);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    const modes = [340, 690, 1180, 2340];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        const env = Math.exp(-t * 28.0);
        const early = i < ctx.sampleRate * 0.008 ? (Math.random() * 2 - 1) * 0.45 : 0;
        let body = 0;
        for (let m = 0; m < modes.length; m++) {
          const detune = ch === 0 ? 1.0 : 1.008 + m * 0.002;
          const decay = Math.exp(-t * (18 + m * 9));
          body += Math.sin(2 * Math.PI * modes[m] * detune * t + m * 0.9) * decay * (0.28 / (m + 1));
        }
        const diffuse = (Math.random() * 2 - 1) * env * 0.22;
        data[i] = (early + body + diffuse) * 0.55;
      }
    }
    return ir;
  }

  private buildNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private route(node: AudioNode, wetAmount = 0.35) {
    if (!this.ctx || !this.dryGain || !this.convolver) return;
    node.connect(this.dryGain);
    if (wetAmount > 0) {
      const send = this.ctx.createGain();
      send.gain.value = wetAmount;
      node.connect(send);
      send.connect(this.convolver);
    }
  }

  private jitter(base: number, pct = 0.045): number {
    return base * (1 + (Math.random() * 2 - 1) * pct);
  }

  private burstNoise(
    ctx: AudioContext,
    startTime: number,
    duration: number,
    freq: number,
    q: number,
    gainPeak: number,
    type: BiquadFilterType = "bandpass",
    wet = 0.3,
    freqEnd?: number
  ) {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, startTime);
    if (freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + duration);
    }
    filter.Q.value = q;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.0025, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    this.route(gain, wet);

    const offset = Math.random() * 0.6;
    src.start(startTime, offset, duration + 0.02);
  }

  private modalPing(
    ctx: AudioContext,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType = "triangle",
    wet = 0.35
  ) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(24, freqEnd), startTime + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.0018);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    this.route(gain, wet);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  /** Mechanical safe dial tick: pawl click + steel wheel resonance + body thud */
  public playDialTick(isMajor = false, directionChanged = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // 1. Crisp 3ms pawl snap (bandpass noise transient)
    this.burstNoise(
      ctx,
      t,
      isMajor ? 0.011 : 0.007,
      this.jitter(isMajor ? 3300 : 2850, 0.06),
      isMajor ? 3.2 : 4.2,
      isMajor ? 0.42 : 0.25,
      "bandpass",
      0.28
    );

    // 2. Dual inharmonic steel wheel modal pings
    this.modalPing(
      ctx,
      t,
      this.jitter(isMajor ? 2480 : 2390),
      this.jitter(isMajor ? 1680 : 1540),
      isMajor ? 0.024 : 0.016,
      isMajor ? 0.14 : 0.08,
      "triangle",
      0.42
    );
    this.modalPing(
      ctx,
      t,
      this.jitter(4180, 0.05),
      this.jitter(2950, 0.05),
      0.012,
      isMajor ? 0.07 : 0.04,
      "sine",
      0.38
    );

    // 3. Heavy hollow door body thud
    this.modalPing(
      ctx,
      t,
      this.jitter(isMajor ? 195 : 178),
      this.jitter(92),
      0.028,
      isMajor ? 0.22 : 0.12,
      "sine",
      0.22
    );

    // 4. Authentic brass fly-wheel pickup click on direction change
    if (directionChanged) {
      const pt = t + 0.014;
      this.burstNoise(ctx, pt, 0.009, this.jitter(1750, 0.05), 5.0, 0.22, "bandpass", 0.35);
      this.modalPing(ctx, pt, this.jitter(1120), this.jitter(640), 0.026, 0.12, "triangle", 0.5);
    }
  }

  /** Two-stage brass fence & heavy steel lever gate engagement */
  public playTumblerEngage(stepIndex: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const pitchScale = 1 + stepIndex * 0.085;

    // Stage 1: brass wheel gate aligns (hollow click)
    this.burstNoise(ctx, t, 0.014, 1900 * pitchScale, 3.0, 0.48, "bandpass", 0.42);
    this.modalPing(ctx, t, 860 * pitchScale, 340 * pitchScale, 0.055, 0.26, "triangle", 0.5);
    this.modalPing(ctx, t, 175 * pitchScale, 74, 0.068, 0.34, "sine", 0.3);

    // Stage 2: steel drop-lever falls solidly into notch (48ms later)
    const t2 = t + 0.048;
    this.burstNoise(ctx, t2, 0.022, 1280 * pitchScale, 2.2, 0.56, "bandpass", 0.48, 620);
    this.modalPing(ctx, t2, 1460 * pitchScale, 520 * pitchScale, 0.075, 0.28, "triangle", 0.58);
    this.modalPing(ctx, t2, 268 * pitchScale, 88, 0.088, 0.42, "sine", 0.38);
  }

  /**
   * Authentic 3-stage heavy safe unlock symphony:
   *  - t=0.00s: relocker snap & cam release
   *  - t=0.13/0.215/0.30s: handle turn + sliding chrome friction + 3 staggered steel bolts retracting
   *  - t=0.42..0.78s: subtle pneumatic gasket release + lubricated steel hinge swing
   */
  public playUnlockSequence() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Stage 1: internal relocker cam snap
    this.burstNoise(ctx, t, 0.018, 2600, 3.0, 0.55, "bandpass", 0.45);
    this.modalPing(ctx, t, 1980, 760, 0.048, 0.25, "triangle", 0.52);
    this.modalPing(ctx, t, 310, 96, 0.085, 0.46, "sine", 0.35);

    // Stage 2: steel handle cam friction sweep + 3 staggered solid bolts retracting
    this.burstNoise(ctx, t + 0.09, 0.26, 620, 1.8, 0.22, "bandpass", 0.4, 1480);

    [0.13, 0.215, 0.3].forEach((offset, idx) => {
      const bt = t + offset;
      const pitch = 1 - idx * 0.07;
      // Heavy metallic clack
      this.burstNoise(ctx, bt, 0.036, 980 * pitch, 1.9, 0.58, "bandpass", 0.5, 420);
      this.modalPing(ctx, bt, 540 * pitch, 165 * pitch, 0.09, 0.34, "sawtooth", 0.42);
      this.modalPing(ctx, bt, 142 * pitch, 54, 0.11, 0.54, "sine", 0.36);
      // Secondary metallic ring of steel bolt hitting retract stop
      this.modalPing(ctx, bt + 0.022, 2240 * pitch, 1420 * pitch, 0.062, 0.14, "sine", 0.62);
    });

    // Stage 3: pneumatic rubber seal suction release + subtle oiled hinge creak
    this.burstNoise(ctx, t + 0.41, 0.22, 420, 1.1, 0.18, "highpass", 0.25, 2200);
    this.modalPing(ctx, t + 0.45, 265, 232, 0.29, 0.085, "sawtooth", 0.45);
    this.burstNoise(ctx, t + 0.46, 0.26, 380, 4.5, 0.1, "bandpass", 0.48, 290);
  }

  /** Heavy 52Hz steel door slam + pneumatic compression + 3 deadbolts slamming shut */
  public playSlamLock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // 1. Massive 52Hz solid steel door frame impact
    this.modalPing(ctx, t, 128, 42, 0.28, 0.78, "sine", 0.55);
    this.modalPing(ctx, t, 285, 68, 0.16, 0.44, "triangle", 0.48);
    this.burstNoise(ctx, t, 0.095, 420, 0.9, 0.62, "lowpass", 0.52, 130);

    // Steel plate high transient rattle
    this.burstNoise(ctx, t + 0.004, 0.055, 2400, 1.5, 0.28, "bandpass", 0.58, 920);
    this.modalPing(ctx, t + 0.006, 1180, 620, 0.09, 0.14, "sine", 0.62);

    // 2. Pneumatic air compression whoosh
    this.burstNoise(ctx, t + 0.015, 0.11, 180, 0.7, 0.2, "lowpass", 0.2, 65);

    // 3. Handle snaps back + 3 heavy bolts slam into frame sockets
    [0.11, 0.185, 0.255].forEach((offset, idx) => {
      const bt = t + offset;
      const p = 0.92 + idx * 0.06;
      this.burstNoise(ctx, bt, 0.032, 1150 * p, 2.2, 0.52, "bandpass", 0.48, 480);
      this.modalPing(ctx, bt, 440 * p, 125 * p, 0.078, 0.36, "triangle", 0.44);
      this.modalPing(ctx, bt, 132 * p, 48, 0.11, 0.48, "sine", 0.34);
    });
  }

  /** Dull double steel deadbolt stop rattle (wrong combo or trying locked handle) */
  public playLockedRattle() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    [0, 0.095, 0.18].forEach((offset, idx) => {
      const rt = t + offset;
      const amp = idx === 2 ? 0.55 : 1.0;
      this.burstNoise(ctx, rt, 0.038, 680 - idx * 70, 2.1, 0.46 * amp, "bandpass", 0.46, 260);
      this.modalPing(ctx, rt, 220 - idx * 18, 72, 0.075, 0.42 * amp, "triangle", 0.4);
      this.modalPing(ctx, rt + 0.012, 1160, 480, 0.032, 0.16 * amp, "square", 0.38);
    });
  }

  /** Night-drop weighted steel chute flap opening, slide, baffle clatter & interior thud */
  public playNightDrop() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    // 1. Flap lift click
    this.burstNoise(ctx, t, 0.018, 2100, 3.0, 0.36, "bandpass", 0.38);
    this.modalPing(ctx, t, 760, 420, 0.04, 0.22, "triangle", 0.42);

    // 2. Document sliding down metal chute
    this.burstNoise(ctx, t + 0.05, 0.14, 1400, 1.4, 0.18, "bandpass", 0.32, 620);

    // 3. Weighted baffle clangs shut + soft internal thud
    const t2 = t + 0.19;
    this.modalPing(ctx, t2, 185, 62, 0.13, 0.46, "sine", 0.45);
    this.burstNoise(ctx, t2, 0.045, 920, 2.0, 0.44, "bandpass", 0.5, 360);
    this.modalPing(ctx, t2 + 0.055, 640, 290, 0.065, 0.22, "triangle", 0.55);
  }
}
