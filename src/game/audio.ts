/** Fully synthesised race audio (no sample files). One shared instance. */
export interface AudioFrame {
  rpm: number; // 0..1
  throttle: number;
  speed: number; // 0..1
  screech: number; // 0..1
  curb: boolean;
  offroad: number;
  rain: number;
  rivalRpm: number;
  rivalGain: number; // 0..1 proximity of the nearest rival
  crowd: number; // 0..1 proximity to the grandstands
}

class RaceAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted = false;
  private o1!: OscillatorNode;
  private o2!: OscillatorNode;
  private o3!: OscillatorNode;
  private engFilter!: BiquadFilterNode;
  private engGain!: GainNode;
  private rivalOsc!: OscillatorNode;
  private rivalFilter!: BiquadFilterNode;
  private rivalGain!: GainNode;
  private windGain!: GainNode;
  private screechGain!: GainNode;
  private screechFilter!: BiquadFilterNode;
  private rumbleGain!: GainNode;
  private rainGain!: GainNode;
  private crowdGain!: GainNode;
  private noise!: AudioBuffer;

  /** must be called after a user gesture */
  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 5;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      // --- player engine: three oscillators -> soft clip -> tracking low-pass
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(257);
      for (let i = 0; i < 257; i++) curve[i] = Math.tanh(((i - 128) / 128) * 2.6);
      shaper.curve = curve;
      this.engFilter = ctx.createBiquadFilter();
      this.engFilter.type = "lowpass";
      this.engFilter.Q.value = 3;
      this.engGain = ctx.createGain();
      this.engGain.gain.value = 0;
      const mk = (type: OscillatorType, gain: number) => {
        const o = ctx.createOscillator();
        o.type = type;
        const g = ctx.createGain();
        g.gain.value = gain;
        o.connect(g);
        g.connect(shaper);
        o.start();
        return o;
      };
      this.o1 = mk("sawtooth", 0.5);
      this.o2 = mk("sawtooth", 0.3);
      this.o3 = mk("square", 0.25);
      shaper.connect(this.engFilter);
      this.engFilter.connect(this.engGain);
      this.engGain.connect(this.master);

      // --- nearest rival engine
      this.rivalOsc = ctx.createOscillator();
      this.rivalOsc.type = "sawtooth";
      this.rivalFilter = ctx.createBiquadFilter();
      this.rivalFilter.type = "lowpass";
      this.rivalFilter.frequency.value = 1200;
      this.rivalGain = ctx.createGain();
      this.rivalGain.gain.value = 0;
      this.rivalOsc.connect(this.rivalFilter);
      this.rivalFilter.connect(this.rivalGain);
      this.rivalGain.connect(this.master);
      this.rivalOsc.start();

      // --- looping noise beds
      const bed = (type: BiquadFilterType, freq: number, q: number, rate = 1) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = true;
        src.playbackRate.value = rate;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(f);
        f.connect(g);
        g.connect(this.master!);
        src.start();
        return { f, g };
      };
      this.windGain = bed("bandpass", 700, 0.5).g;
      const scr = bed("bandpass", 1500, 7, 1.6);
      this.screechGain = scr.g;
      this.screechFilter = scr.f;
      this.rumbleGain = bed("lowpass", 120, 1, 0.6).g;
      this.rainGain = bed("highpass", 3200, 0.4).g;
      this.crowdGain = bed("bandpass", 950, 0.7, 0.8).g;
    } catch {
      this.ctx = null;
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.04);
  }

  update(f: AudioFrame) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = 58 + f.rpm * 245;
    this.o1.frequency.setTargetAtTime(base, t, 0.025);
    this.o2.frequency.setTargetAtTime(base * 2.01, t, 0.025);
    this.o3.frequency.setTargetAtTime(base * 0.5, t, 0.025);
    this.engFilter.frequency.setTargetAtTime(500 + f.rpm * 3600 + f.throttle * 900, t, 0.04);
    this.engGain.gain.setTargetAtTime(0.09 + f.throttle * 0.13 + f.rpm * 0.05, t, 0.04);
    this.rivalOsc.frequency.setTargetAtTime(62 + f.rivalRpm * 250, t, 0.05);
    this.rivalGain.gain.setTargetAtTime(f.rivalGain * 0.09, t, 0.08);
    this.windGain.gain.setTargetAtTime(f.speed * f.speed * 0.16, t, 0.1);
    this.screechGain.gain.setTargetAtTime(Math.min(1, f.screech) * 0.2, t, 0.05);
    this.screechFilter.frequency.setTargetAtTime(1200 + f.screech * 800, t, 0.05);
    this.rumbleGain.gain.setTargetAtTime((f.curb ? 0.5 : 0) * f.speed + f.offroad * 0.35 * Math.min(1, f.speed * 3), t, 0.03);
    this.rainGain.gain.setTargetAtTime(f.rain * 0.09, t, 0.3);
    this.crowdGain.gain.setTargetAtTime(f.crowd * 0.07, t, 0.3);
  }

  /** fade all continuous sounds (pause / end of session) */
  silence() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const g of [this.engGain, this.rivalGain, this.windGain, this.screechGain, this.rumbleGain, this.rainGain, this.crowdGain]) {
      g.gain.setTargetAtTime(0, t, 0.05);
    }
  }

  private burst(dur: number, freq: number, gain: number, type: BiquadFilterType = "lowpass") {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = "square", endFreq?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  shift(up: boolean) {
    this.burst(0.07, up ? 2400 : 1400, 0.16, "bandpass");
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.engGain.gain.cancelScheduledValues(t);
      this.engGain.gain.setTargetAtTime(0.03, t, 0.008);
    }
  }
  collision(intensity: number) {
    this.burst(0.3, 500 + intensity * 900, 0.2 + intensity * 0.5);
    this.tone(95, 0.26, 0.3 + intensity * 0.4, "sine", 34);
  }
  backfire() {
    this.burst(0.08, 2600, 0.18, "bandpass");
    this.tone(120, 0.1, 0.22, "sine", 45);
  }
  beep(final: boolean) { this.tone(final ? 880 : 440, final ? 0.7 : 0.22, 0.2); }
  click() { this.tone(1300, 0.06, 0.07, "sine"); }
  chime() { this.tone(660, 0.12, 0.1, "sine"); this.tone(990, 0.3, 0.08, "sine"); }
}

export const audio = new RaceAudio();
