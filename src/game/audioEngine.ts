export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine (dual saw/triangle + sub-rumble routed through resonant lowpass)
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  // Nitro boost turbine
  private boostOsc: OscillatorNode | null = null;
  private boostGain: GainNode | null = null;

  // Drift tire screech + wet hiss
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;

  // Variable rain ambience
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;

  // Low urban city hum (sub-bass cavern drone + street air rumble)
  private cityHumOsc: OscillatorNode | null = null;
  private cityHumGain: GainNode | null = null;
  private cityNoiseGain: GainNode | null = null;

  // Passing traffic Doppler whoosh (road roar + harmonic pitch shift + stereo pan)
  private trafficOsc: OscillatorNode | null = null;
  private trafficNoiseFilter: BiquadFilterNode | null = null;
  private trafficGain: GainNode | null = null;
  private trafficPanner: StereoPannerNode | null = null;

  private unlocked = false;
  private muted = false;
  private disposed = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public unlock(): void {
    if (this.disposed || this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.44;
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Engine Triple-Oscillator Synthesizer (rises cleanly with gear RPM + road speed)
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 320;
      engFilter.Q.value = 2.4;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.08;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 52;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 104;

      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.value = 26;

      const subGain = ctx.createGain();
      subGain.gain.value = 0.55;

      osc1.connect(engFilter);
      osc2.connect(engFilter);
      subOsc.connect(subGain);
      subGain.connect(engFilter);
      engFilter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();
      subOsc.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineSubOsc = subOsc;
      this.engineFilter = engFilter;
      this.engineGain = engGain;

      // 2. Nitro Boost Turbine Whine
      const boostOsc = ctx.createOscillator();
      boostOsc.type = 'sine';
      boostOsc.frequency.value = 380;
      const boostGain = ctx.createGain();
      boostGain.gain.value = 0;
      boostOsc.connect(boostGain);
      boostGain.connect(master);
      boostOsc.start();
      this.boostOsc = boostOsc;
      this.boostGain = boostGain;

      // 3. Shared Procedural Pink/White Noise Buffer (2s seamless loop)
      const bufSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.16) * 1.4));
      }

      // 4. Rain Ambience Loop (bandpass shifts darker/heavier in downpour)
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1650;
      rainFilter.Q.value = 0.55;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.09;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(master);
      rainSrc.start();
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      // 5. Tire Screech & Wet Asphalt Skid Noise Loop
      const screechSrc = ctx.createBufferSource();
      screechSrc.buffer = noiseBuf;
      screechSrc.loop = true;
      const screechFilter = ctx.createBiquadFilter();
      screechFilter.type = 'bandpass';
      screechFilter.frequency.value = 1150;
      screechFilter.Q.value = 5.2;
      const screechGain = ctx.createGain();
      screechGain.gain.value = 0;
      screechSrc.connect(screechFilter);
      screechFilter.connect(screechGain);
      screechGain.connect(master);
      screechSrc.start();
      this.screechFilter = screechFilter;
      this.screechGain = screechGain;

      // 6. Low City Hum (sub-urban transformer drone + distant canyon air rumble)
      const humOsc = ctx.createOscillator();
      humOsc.type = 'sine';
      humOsc.frequency.value = 54;
      const humGain = ctx.createGain();
      humGain.gain.value = 0.045;
      humOsc.connect(humGain);
      humGain.connect(master);
      humOsc.start();
      this.cityHumOsc = humOsc;
      this.cityHumGain = humGain;

      const cityNoiseSrc = ctx.createBufferSource();
      cityNoiseSrc.buffer = noiseBuf;
      cityNoiseSrc.loop = true;
      const cityNoiseFilter = ctx.createBiquadFilter();
      cityNoiseFilter.type = 'lowpass';
      cityNoiseFilter.frequency.value = 145;
      const cityNoiseGain = ctx.createGain();
      cityNoiseGain.gain.value = 0.075;
      cityNoiseSrc.connect(cityNoiseFilter);
      cityNoiseFilter.connect(cityNoiseGain);
      cityNoiseGain.connect(master);
      cityNoiseSrc.start();
      this.cityNoiseGain = cityNoiseGain;

      // 7. Passing Traffic Whoosh + Doppler Synth
      const trafficNoiseSrc = ctx.createBufferSource();
      trafficNoiseSrc.buffer = noiseBuf;
      trafficNoiseSrc.loop = true;
      const trafficNoiseFilter = ctx.createBiquadFilter();
      trafficNoiseFilter.type = 'bandpass';
      trafficNoiseFilter.frequency.value = 460;
      trafficNoiseFilter.Q.value = 1.1;

      const trafficOsc = ctx.createOscillator();
      trafficOsc.type = 'triangle';
      trafficOsc.frequency.value = 95;
      const trafficOscGain = ctx.createGain();
      trafficOscGain.gain.value = 0.25;

      const trafficGain = ctx.createGain();
      trafficGain.gain.value = 0;

      let trafficDest: AudioNode = master;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = 0;
        panner.connect(master);
        trafficDest = panner;
        this.trafficPanner = panner;
      }

      trafficNoiseSrc.connect(trafficNoiseFilter);
      trafficNoiseFilter.connect(trafficGain);
      trafficOsc.connect(trafficOscGain);
      trafficOscGain.connect(trafficGain);
      trafficGain.connect(trafficDest);

      trafficNoiseSrc.start();
      trafficOsc.start();
      this.trafficOsc = trafficOsc;
      this.trafficNoiseFilter = trafficNoiseFilter;
      this.trafficGain = trafficGain;

      this.unlocked = true;
    } catch {
      // AudioContext unavailable in restricted headless contexts
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.44, this.ctx.currentTime, 0.05);
    }
  }

  public update(
    rpmNorm: number,
    throttle: number,
    slipRatio: number,
    isBoosting: boolean,
    speedNorm: number,
    rainIntensity = 0.65,
    trafficProximity = 0,
    trafficClosingNorm = 0,
    trafficPan = 0,
    tourMode = false,
  ): void {
    if (!this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // 1. Engine pitch scales smoothly upward with both RPM and road speed
    if (
      this.engineOsc1 &&
      this.engineOsc2 &&
      this.engineSubOsc &&
      this.engineFilter &&
      this.engineGain
    ) {
      const pitchBase = 44 + rpmNorm * 118 + speedNorm * 88 + (isBoosting ? 24 : 0);
      this.engineOsc1.frequency.setTargetAtTime(pitchBase, now, 0.04);
      this.engineOsc2.frequency.setTargetAtTime(pitchBase * 2.01, now, 0.04);
      this.engineSubOsc.frequency.setTargetAtTime(pitchBase * 0.5, now, 0.04);
      this.engineFilter.frequency.setTargetAtTime(
        210 + rpmNorm * 820 + speedNorm * 580 + throttle * 320,
        now,
        0.05,
      );
      const engVol = tourMode ? 0.015 : 0.05 + throttle * 0.075 + rpmNorm * 0.055;
      this.engineGain.gain.setTargetAtTime(engVol, now, 0.05);
    }

    // 2. Nitro boost turbine
    if (this.boostOsc && this.boostGain) {
      this.boostOsc.frequency.setTargetAtTime(isBoosting ? 540 + speedNorm * 420 : 280, now, 0.08);
      this.boostGain.gain.setTargetAtTime(isBoosting && !tourMode ? 0.075 : 0, now, 0.06);
    }

    // 3. Tire drift / slip noise
    if (this.screechGain && this.screechFilter) {
      const skidVol = tourMode
        ? 0
        : Math.min(0.21, Math.max(0, (slipRatio - 0.16) * 0.32) * Math.min(1, speedNorm * 2.4));
      this.screechGain.gain.setTargetAtTime(skidVol, now, 0.035);
      this.screechFilter.frequency.setTargetAtTime(940 + slipRatio * 740, now, 0.045);
    }

    // 4. Variable rain ambience
    if (this.rainGain && this.rainFilter) {
      const rainVol = Math.max(0.012, 0.02 + rainIntensity * 0.16 + speedNorm * 0.045);
      this.rainGain.gain.setTargetAtTime(rainVol, now, 0.18);
      this.rainFilter.frequency.setTargetAtTime(1250 + rainIntensity * 950, now, 0.25);
    }

    // 5. Low urban city hum
    if (this.cityHumOsc && this.cityHumGain && this.cityNoiseGain) {
      const pulse = 53 + Math.sin(now * 0.35) * 2.5;
      this.cityHumOsc.frequency.setTargetAtTime(pulse, now, 0.2);
      this.cityHumGain.gain.setTargetAtTime(tourMode ? 0.06 : 0.045, now, 0.2);
      this.cityNoiseGain.gain.setTargetAtTime(tourMode ? 0.095 : 0.072, now, 0.2);
    }

    // 6. Passing traffic whoosh & Doppler pitch shift
    if (this.trafficGain && this.trafficOsc && this.trafficNoiseFilter) {
      const clampedProx = Math.max(0, Math.min(1, trafficProximity));
      const clampedClose = Math.max(-1, Math.min(1, trafficClosingNorm));
      const tVol = clampedProx * clampedProx * 0.17;
      const dopplerMult = 1 + clampedClose * 0.32;
      this.trafficGain.gain.setTargetAtTime(tVol, now, 0.04);
      this.trafficOsc.frequency.setTargetAtTime(92 * dopplerMult, now, 0.045);
      this.trafficNoiseFilter.frequency.setTargetAtTime(420 * dopplerMult + clampedProx * 380, now, 0.045);
      if (this.trafficPanner) {
        this.trafficPanner.pan.setTargetAtTime(Math.max(-1, Math.min(1, trafficPan)), now, 0.05);
      }
    }
  }

  public playChime(kind: 'checkpoint' | 'trap' | 'finish' | 'impact'): void {
    if (!this.unlocked || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (kind === 'impact') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.19);
      return;
    }

    const freqs =
      kind === 'finish'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'trap'
          ? [659.25, 987.77]
          : [587.33, 880];

    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.065;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
