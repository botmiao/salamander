// Procedural Web Audio API Synthesizer & Cinema-Grade Arcade Sound Engine
// Zero external audio files — layered synthwave BGM + tactile 3D arcade SFX

const THEMES = {
  // Heroic atmospheric synthwave title motif (D minor)
  title: {
    stepMs: 112,
    drums: false,
    bass: [38, 0, 38, 45, 41, 0, 41, 48, 43, 0, 43, 50, 45, 43, 41, 40],
    lead: [62, 0, 65, 69, 74, 0, 72, 69, 67, 0, 69, 72, 69, 0, 65, 0],
    arp:  [50, 57, 62, 57, 53, 60, 65, 60, 55, 62, 67, 62, 57, 64, 69, 64],
  },
  // Stage 0 — Bio / Solar: Classic driving Salamander D-minor synthwave
  stage0: {
    stepMs: 104,
    drums: true,
    bass: [38, 38, 50, 38, 38, 38, 50, 45, 34, 34, 46, 34, 36, 36, 48, 43],
    lead: [
      69, 0, 74, 0, 72, 74, 76, 74, 72, 69, 65, 0, 67, 69, 72, 69,
      74, 0, 77, 0, 76, 74, 72, 69, 70, 69, 67, 65, 67, 69, 64, 0,
    ],
    arp:  [50, 53, 57, 62, 50, 53, 57, 62, 46, 50, 53, 58, 48, 52, 55, 60],
  },
  // Stage 1 — Fortress / Thrust: Energetic E-minor high-altitude assault
  stage1: {
    stepMs: 100,
    drums: true,
    bass: [40, 40, 52, 40, 43, 43, 55, 43, 45, 45, 57, 45, 47, 45, 43, 42],
    lead: [
      76, 79, 83, 0, 81, 79, 76, 74, 71, 74, 76, 79, 78, 76, 74, 0,
      76, 83, 86, 83, 81, 79, 78, 76, 79, 78, 76, 74, 71, 0, 74, 0,
    ],
    arp:  [52, 55, 59, 64, 55, 59, 62, 67, 57, 60, 64, 69, 59, 62, 66, 71],
  },
  // Stage 2 — Cryo / Void / Forge: Relentless C-minor dark synthwave
  stage2: {
    stepMs: 98,
    drums: true,
    bass: [36, 48, 36, 48, 39, 51, 39, 51, 41, 53, 41, 53, 43, 55, 43, 46],
    lead: [
      72, 0, 75, 79, 84, 82, 79, 75, 77, 79, 80, 79, 77, 75, 74, 0,
      72, 75, 79, 82, 84, 0, 86, 84, 82, 79, 77, 75, 74, 75, 79, 0,
    ],
    arp:  [48, 55, 60, 63, 51, 58, 63, 67, 53, 60, 65, 68, 55, 62, 67, 71],
  },
  // Boss — Menacing D-Phrygian heavy chromatic ostinato
  boss: {
    stepMs: 94,
    drums: true,
    heavyDrums: true,
    bass: [38, 39, 38, 41, 38, 42, 38, 45, 38, 39, 38, 41, 43, 42, 41, 39],
    lead: [74, 75, 74, 77, 81, 0, 80, 77, 74, 75, 77, 80, 81, 83, 86, 0],
    arp:  [50, 57, 62, 65, 51, 58, 63, 66, 50, 57, 62, 65, 55, 61, 67, 70],
  },
  // Escape — Urgent Red-Alert Core Meltdown alarm bassline!
  escape: {
    stepMs: 84,
    drums: true,
    heavyDrums: true,
    alarm: true,
    bass: [33, 45, 33, 45, 34, 46, 34, 46, 33, 45, 36, 48, 39, 38, 36, 34],
    lead: [69, 0, 75, 0, 69, 0, 75, 74, 69, 0, 76, 0, 81, 79, 75, 74],
    arp:  [57, 63, 69, 63, 58, 64, 70, 64, 57, 63, 69, 75, 63, 62, 60, 58],
  },
};

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.compressor = null;
    this.master = null;
    this.bgmGain = null;
    this.bgmFilter = null;
    this.sfxGain = null;
    this.noiseBuf = null;

    this.bgmEnabled = true;
    this.sfxEnabled = true;
    this.theme = 'title';
    this.bulletTime = false;

    this.bgmTimer = null;
    this.step = 0;
    this._tickCount = 0;
    this._currentIntervalMs = 105;

    // Rate-limiters to keep dense combat crisp and non-clipping
    this._lastShotMs = 0;
    this._lastHitMs = 0;
    this._lastGrazeMs = 0;
    this._lastLockTickMs = 0;
    this._lastEnemyWarnMs = 0;
  }

  init() {
    if (typeof window === 'undefined') return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;

    try {
      this.ctx = new AC();

      // Master bus with gentle arcade glue compression
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-12, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.004, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);

      this.master = this.ctx.createGain();
      this.master.gain.setValueAtTime(0.46, this.ctx.currentTime);
      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);

      // BGM bus with sweepable lowpass filter for Bullet-Time dilation
      this.bgmFilter = this.ctx.createBiquadFilter();
      this.bgmFilter.type = 'lowpass';
      this.bgmFilter.frequency.setValueAtTime(
        this.bulletTime ? 920 : 16000,
        this.ctx.currentTime
      );
      this.bgmFilter.Q.setValueAtTime(
        this.bulletTime ? 2.4 : 0.7,
        this.ctx.currentTime
      );

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.setValueAtTime(
        this.bgmEnabled ? 0.34 : 0,
        this.ctx.currentTime
      );
      this.bgmGain.connect(this.bgmFilter);
      this.bgmFilter.connect(this.compressor);

      // SFX bus
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.setValueAtTime(
        this.sfxEnabled ? 0.72 : 0,
        this.ctx.currentTime
      );
      this.sfxGain.connect(this.compressor);

      // Shared white noise buffer (1.6 seconds)
      const sr = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, Math.floor(sr * 1.6), sr);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      this._startSequencer();
    } catch (_) {
      // Ignore audio init errors in restricted environments
    }
  }

  setBgm(on) {
    this.bgmEnabled = Boolean(on);
    if (this.bgmGain && this.ctx) {
      this.bgmGain.gain.setTargetAtTime(
        this.bgmEnabled ? 0.34 : 0,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  setSfx(on) {
    this.sfxEnabled = Boolean(on);
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(
        this.sfxEnabled ? 0.72 : 0,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  setTheme(name) {
    const key = THEMES[name] ? name : 'stage0';
    if (this.theme !== key) {
      this.theme = key;
      this.step = 0;
      this._tickCount = 0;
      if (this.ctx) {
        const targetMs = THEMES[key].stepMs;
        if (targetMs !== this._currentIntervalMs) {
          this._startSequencer();
        }
      }
    }
  }

  setBulletTime(active) {
    const next = Boolean(active);
    if (this.bulletTime === next) return;
    this.bulletTime = next;

    if (this.bgmFilter && this.ctx) {
      const now = this.ctx.currentTime;
      this.bgmFilter.frequency.cancelScheduledValues(now);
      this.bgmFilter.frequency.setValueAtTime(this.bgmFilter.frequency.value, now);
      if (next) {
        // Dramatic downward lowpass sweep for noir time dilation
        this.bgmFilter.frequency.exponentialRampToValueAtTime(880, now + 0.24);
        this.bgmFilter.Q.setTargetAtTime(2.6, now, 0.08);
      } else {
        // Crisp snap back to full-spectrum arcade mix
        this.bgmFilter.frequency.exponentialRampToValueAtTime(16000, now + 0.22);
        this.bgmFilter.Q.setTargetAtTime(0.7, now, 0.06);
      }
    }
  }

  _midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  _nowMs() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  _canPlaySfx() {
    if (!this.sfxEnabled || !this.ctx) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running';
  }

  _playTone(freq, dur, type = 'sawtooth', vol = 0.2, dest = null, slideTo = null, delay = 0, attack = 0.006) {
    if (!this.ctx || !freq || freq <= 0) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(18, freq), t);
    if (slideTo != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(18, slideTo), t + Math.max(0.01, dur));
    }

    const atk = Math.min(attack, dur * 0.4);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + Math.max(0.002, atk));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.012, dur));

    osc.connect(g);
    g.connect(dest || this.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  _playNoise(dur, startFreq = 1200, endFreq = 100, vol = 0.25, dest = null, filterType = 'lowpass', q = 1.0, delay = 0) {
    if (!this.ctx || !this.noiseBuf) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const flt = this.ctx.createBiquadFilter();
    flt.type = filterType;
    flt.frequency.setValueAtTime(Math.max(30, startFreq), t);
    if (endFreq != null && endFreq !== startFreq) {
      flt.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + Math.max(0.01, dur));
    }
    flt.Q.setValueAtTime(q, t);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.012, dur));

    src.connect(flt);
    flt.connect(g);
    g.connect(dest || this.sfxGain);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  _startSequencer() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    const patInit = THEMES[this.theme] || THEMES.stage0;
    this._currentIntervalMs = patInit.stepMs || 104;

    this.bgmTimer = setInterval(() => {
      if (!this.ctx || !this.bgmEnabled || this.ctx.state !== 'running') return;

      this._tickCount++;
      // During Bullet-Time, drop BGM tempo to half-speed (every other tick advances step)
      if (this.bulletTime && (this._tickCount & 1) === 1) {
        return;
      }

      const pat = THEMES[this.theme] || THEMES.stage0;
      const s = this.step;
      const pitchMult = this.bulletTime ? 0.82 : 1.0;
      const durMult = this.bulletTime ? 1.72 : 1.0;

      const bNote = pat.bass[s % pat.bass.length];
      const lNote = pat.lead[s % pat.lead.length];
      const aNote = pat.arp[s % pat.arp.length];

      // Layered synthwave bass (sawtooth punch + warm sub triangle)
      if (bNote) {
        const bf = this._midiToFreq(bNote) * pitchMult;
        this._playTone(bf, 0.115 * durMult, 'sawtooth', 0.21, this.bgmGain);
        this._playTone(bf * 0.5, 0.125 * durMult, 'triangle', 0.13, this.bgmGain);
      }

      // Driving lead melody (slightly detuned dual-wave feel on accented beats)
      if (lNote) {
        const lf = this._midiToFreq(lNote) * pitchMult;
        this._playTone(lf, 0.165 * durMult, 'square', 0.105, this.bgmGain);
        if (s % 4 === 0) {
          this._playTone(lf * 1.004, 0.15 * durMult, 'sawtooth', 0.055, this.bgmGain);
        }
      }

      // Shimmering 16th-note synthwave arpeggio
      if (aNote && (s % 2 === 0 || pat.heavyDrums)) {
        const af = this._midiToFreq(aNote) * pitchMult;
        this._playTone(af, 0.075 * durMult, 'triangle', 0.085, this.bgmGain);
      }

      // Escape theme urgent red-alert alarm synth pulse on beat 0 & 8
      if (pat.alarm && s % 8 === 0) {
        const hi = 740 * pitchMult;
        const lo = 520 * pitchMult;
        this._playTone(hi, 0.14 * durMult, 'sawtooth', 0.12, this.bgmGain, lo);
      }

      // Procedural arcade percussion
      if (pat.drums) {
        const kickBeat = pat.heavyDrums ? (s % 4 === 0 || s % 16 === 14) : (s % 4 === 0);
        if (kickBeat) {
          this._playTone(135 * pitchMult, 0.095 * durMult, 'sine', 0.34, this.bgmGain, 32 * pitchMult, 0, 0.002);
        }
        if (s % 4 === 2) {
          // Snare crack + body
          this._playNoise(0.065 * durMult, this.bulletTime ? 1100 : 3200, 420, 0.13, this.bgmGain, 'bandpass', 1.4);
          this._playTone(195 * pitchMult, 0.045 * durMult, 'triangle', 0.11, this.bgmGain, 90 * pitchMult);
        } else if (s % 2 === 1) {
          // Crisp closed hi-hat
          this._playNoise(0.025 * durMult, this.bulletTime ? 2800 : 7500, 5000, 0.045, this.bgmGain, 'highpass', 1.0);
        }
      }

      this.step++;
    }, this._currentIntervalMs);
  }

  // =========================================================================
  // LAYERED ARCADE SFX
  // =========================================================================

  sfxShoot(weaponId = 'pulse') {
    if (!this._canPlaySfx()) return;
    const now = this._nowMs();
    const minGap = weaponId === 'laser' ? 42 : weaponId === 'blackhole' ? 95 : 50;
    if (now - this._lastShotMs < minGap) return;
    this._lastShotMs = now;

    switch (weaponId) {
      case 'laser':
        // High-energy beam hiss + piercing harmonic sweep
        this._playTone(1480, 0.095, 'sawtooth', 0.13, this.sfxGain, 460, 0, 0.003);
        this._playTone(2220, 0.065, 'sine', 0.08, this.sfxGain, 880, 0, 0.003);
        this._playNoise(0.075, 5800, 2200, 0.10, this.sfxGain, 'highpass', 1.5);
        break;

      case 'lightning':
        // Crackling electric arc snap
        this._playTone(1950, 0.045, 'sawtooth', 0.11, this.sfxGain, 520, 0, 0.002);
        this._playTone(1120, 0.055, 'square', 0.09, this.sfxGain, 2600, 0.018, 0.002);
        this._playNoise(0.055, 4200, 1400, 0.16, this.sfxGain, 'bandpass', 3.5);
        break;

      case 'blackhole':
        // Deep sub-bass gravity pulse
        this._playTone(195, 0.24, 'sine', 0.28, this.sfxGain, 34, 0, 0.008);
        this._playTone(130, 0.20, 'triangle', 0.16, this.sfxGain, 42, 0.01, 0.008);
        this._playNoise(0.18, 420, 95, 0.14, this.sfxGain, 'bandpass', 4.0);
        break;

      case 'ripple':
        // Resonant harmonic expanding ring
        this._playTone(460, 0.12, 'triangle', 0.16, this.sfxGain, 1020, 0, 0.004);
        this._playTone(920, 0.11, 'sine', 0.10, this.sfxGain, 1540, 0.012, 0.004);
        break;

      case 'pulse':
      default:
        // Punchy plasma bolt
        this._playTone(840, 0.065, 'square', 0.10, this.sfxGain, 250, 0, 0.002);
        this._playTone(420, 0.05, 'triangle', 0.12, this.sfxGain, 110, 0, 0.002);
        break;
    }
  }

  sfxHit(heavy = false, armor = false, combo = 1) {
    if (!this._canPlaySfx()) return;
    const now = this._nowMs();
    if (now - this._lastHitMs < 32) return;
    this._lastHitMs = now;

    // Subtle pitch escalation with combo count
    const comboMult = 1 + Math.min(Math.max(0, combo - 1), 30) * 0.022;

    if (armor) {
      // Crisp metallic deflection clink
      this._playTone(1380 * comboMult, 0.055, 'triangle', 0.13, this.sfxGain, 760 * comboMult, 0, 0.002);
      this._playTone(2150 * comboMult, 0.04, 'sine', 0.08, this.sfxGain, 1650 * comboMult, 0, 0.002);
      this._playNoise(0.03, 5200, 2600, 0.09, this.sfxGain, 'bandpass', 4.0);
    } else if (heavy) {
      // Heavy metallic crunch + punch
      this._playTone(240 * comboMult, 0.085, 'sawtooth', 0.16, this.sfxGain, 78, 0, 0.002);
      this._playTone(680 * comboMult, 0.045, 'triangle', 0.11, this.sfxGain, 240, 0, 0.002);
      this._playNoise(0.065, 2200, 480, 0.15, this.sfxGain, 'bandpass', 1.8);
    } else {
      // Tactile crisp arcade hit transient
      this._playTone(340 * comboMult, 0.045, 'triangle', 0.11, this.sfxGain, 130 * comboMult, 0, 0.002);
      this._playNoise(0.026, 3400, 1100, 0.08, this.sfxGain, 'bandpass', 2.2);
    }
  }

  sfxPartBreak() {
    if (!this._canPlaySfx()) return;
    // Heavy metallic crunch
    this._playNoise(0.32, 1800, 180, 0.34, this.sfxGain, 'lowpass', 1.4);
    this._playTone(170, 0.28, 'sawtooth', 0.24, this.sfxGain, 38, 0, 0.003);
    this._playTone(740, 0.16, 'square', 0.14, this.sfxGain, 210, 0, 0.002);
    this._playTone(1090, 0.14, 'triangle', 0.12, this.sfxGain, 330, 0.015, 0.002);
    // Secondary electrical discharge crackle
    this._playNoise(0.07, 5600, 1800, 0.18, this.sfxGain, 'bandpass', 4.5, 0.08);
    this._playTone(1680, 0.055, 'sawtooth', 0.11, this.sfxGain, 620, 0.085, 0.002);
    this._playNoise(0.09, 4800, 1200, 0.15, this.sfxGain, 'bandpass', 3.8, 0.15);
    this._playTone(1240, 0.07, 'square', 0.09, this.sfxGain, 380, 0.16, 0.002);
  }

  sfxExplode(big = false) {
    if (!this._canPlaySfx()) return;
    if (big) {
      // Multi-layered boss / battleship explosion + deep sub-bass boom (80Hz -> 24Hz)
      this._playTone(80, 0.62, 'sine', 0.42, this.sfxGain, 24, 0, 0.004);
      this._playTone(145, 0.46, 'sawtooth', 0.24, this.sfxGain, 28, 0, 0.004);
      this._playNoise(0.68, 950, 70, 0.44, this.sfxGain, 'lowpass', 0.9);
      // Secondary debris shockwave crackle
      this._playNoise(0.32, 2600, 320, 0.20, this.sfxGain, 'bandpass', 1.4, 0.06);
      this._playTone(95, 0.40, 'triangle', 0.22, this.sfxGain, 26, 0.10, 0.006);
    } else {
      // Crisp layered fighter explosion + tight sub punch (80Hz -> 24Hz)
      this._playTone(80, 0.22, 'sine', 0.26, this.sfxGain, 24, 0, 0.003);
      this._playTone(210, 0.13, 'square', 0.12, this.sfxGain, 52, 0, 0.003);
      this._playNoise(0.22, 1600, 110, 0.25, this.sfxGain, 'lowpass', 1.1);
    }
  }

  sfxLockTick(count = 1) {
    if (!this._canPlaySfx()) return;
    const now = this._nowMs();
    if (now - this._lastLockTickMs < 26) return;
    this._lastLockTickMs = now;

    // Crisp fighter-jet radar lock chirp escalating in pitch across 1..8
    const step = Math.max(1, Math.min(12, count));
    const baseFreq = 980 * Math.pow(1.085, step - 1);
    this._playTone(baseFreq, 0.048, 'sine', 0.16, this.sfxGain, baseFreq * 1.14, 0, 0.002);
    this._playTone(baseFreq * 1.5, 0.036, 'triangle', 0.09, this.sfxGain, baseFreq * 1.65, 0.012, 0.002);
  }

  sfxMissileSalvo() {
    if (!this._canPlaySfx()) return;
    // Rapid staggered whooshing rocket salvo launch
    for (let i = 0; i < 4; i++) {
      const d = i * 0.042;
      this._playNoise(0.18, 650 + i * 180, 3200 + i * 250, 0.16, this.sfxGain, 'bandpass', 2.0, d);
      this._playTone(260 + i * 45, 0.11, 'sawtooth', 0.09, this.sfxGain, 760 + i * 80, d, 0.004);
      this._playTone(130, 0.06, 'sine', 0.12, this.sfxGain, 48, d, 0.002);
    }
  }

  sfxEnemyLockWarn(urgency = 0.5) {
    if (!this._canPlaySfx()) return;
    const u = Math.max(0, Math.min(1, urgency));
    const now = this._nowMs();
    // Dynamically scale cadence with urgency (classic Ace Combat RWR escalation)
    const minInterval = 340 - u * 200; // 340ms down to 140ms
    if (now - this._lastEnemyWarnMs < minInterval) return;
    this._lastEnemyWarnMs = now;

    const freq = 1220 + u * 680;
    const beepDur = 0.042 - u * 0.012;
    const gap = 0.068 - u * 0.024;
    const count = u > 0.72 ? 3 : 2;

    for (let i = 0; i < count; i++) {
      const d = i * gap;
      this._playTone(freq, beepDur, 'square', 0.11 + u * 0.05, this.sfxGain, freq * 1.03, d, 0.002);
      this._playTone(freq * 2, beepDur * 0.7, 'sine', 0.05, this.sfxGain, null, d, 0.002);
    }
  }

  sfxFlare() {
    if (!this._canPlaySfx()) return;
    // Bright popping chaff & flare deployment burst
    for (let i = 0; i < 3; i++) {
      const d = i * 0.036;
      this._playTone(920 + i * 240, 0.045, 'triangle', 0.16, this.sfxGain, 280, d, 0.002);
      this._playNoise(0.11, 6400, 1600, 0.17, this.sfxGain, 'highpass', 1.2, d);
    }
    // Warm incandescent flare hiss tail
    this._playNoise(0.28, 3800, 900, 0.14, this.sfxGain, 'bandpass', 1.5, 0.04);
  }

  sfxBarrelRoll(deflect = false) {
    if (!this._canPlaySfx()) return;
    // Aerodynamic swoosh arc
    this._playNoise(0.11, 280, 1450, 0.16, this.sfxGain, 'bandpass', 2.4, 0);
    this._playNoise(0.14, 1450, 240, 0.15, this.sfxGain, 'bandpass', 2.2, 0.09);
    this._playTone(220, 0.16, 'sine', 0.11, this.sfxGain, 440, 0, 0.01);
    this._playTone(440, 0.12, 'sine', 0.08, this.sfxGain, 170, 0.10, 0.008);

    if (deflect) {
      // Resonant metallic parry clang + bright harmonic ring!
      this._playTone(1180, 0.24, 'triangle', 0.22, this.sfxGain, 1020, 0, 0.002);
      this._playTone(1795, 0.20, 'sine', 0.18, this.sfxGain, 1680, 0, 0.002);
      this._playTone(2840, 0.14, 'square', 0.10, this.sfxGain, 2400, 0.004, 0.002);
      this._playNoise(0.06, 6200, 2400, 0.16, this.sfxGain, 'bandpass', 5.0, 0);
    }
  }

  sfxOverdrive() {
    if (!this._canPlaySfx()) return;
    // Dramatic Inception/Matrix bass drop time-freeze warp
    this._playTone(540, 0.56, 'sawtooth', 0.24, this.sfxGain, 42, 0, 0.005);
    this._playTone(190, 0.72, 'sine', 0.40, this.sfxGain, 26, 0.02, 0.008);
    this._playTone(285, 0.60, 'triangle', 0.18, this.sfxGain, 38, 0.04, 0.01);
    this._playNoise(0.45, 3400, 140, 0.24, this.sfxGain, 'lowpass', 3.2, 0);
    // Shimmering crystalline freeze halo
    this._playTone(1320, 0.30, 'sine', 0.09, this.sfxGain, 440, 0.03, 0.01);
  }

  sfxPowerup() {
    if (!this._canPlaySfx()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this._playTone(f, 0.10, 'square', 0.14, this.sfxGain, null, i * 0.048, 0.003);
      this._playTone(f * 2, 0.08, 'sine', 0.07, this.sfxGain, null, i * 0.048, 0.003);
    });
  }

  sfxCapsule() {
    if (!this._canPlaySfx()) return;
    this._playTone(660, 0.07, 'sine', 0.16, this.sfxGain, 880, 0, 0.003);
    this._playTone(990, 0.10, 'sine', 0.16, this.sfxGain, 1320, 0.055, 0.003);
  }

  sfxWarning() {
    if (!this._canPlaySfx()) return;
    // Menacing dual-pulse boss warning klaxon
    for (let i = 0; i < 2; i++) {
      const d = i * 0.28;
      this._playTone(460, 0.20, 'sawtooth', 0.22, this.sfxGain, 310, d, 0.005);
      this._playTone(230, 0.20, 'square', 0.14, this.sfxGain, 155, d, 0.005);
    }
  }

  sfxEscapeAlarm() {
    if (!this._canPlaySfx()) return;
    // Urgent red-alert reactor meltdown siren pulse
    this._playTone(880, 0.13, 'sawtooth', 0.18, this.sfxGain, 620, 0, 0.004);
    this._playTone(620, 0.13, 'sawtooth', 0.18, this.sfxGain, 940, 0.14, 0.004);
    this._playTone(110, 0.24, 'sine', 0.18, this.sfxGain, 55, 0, 0.005);
  }

  sfxKonami() {
    if (!this._canPlaySfx()) return;
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    fanfare.forEach((f, i) => {
      const dur = i === fanfare.length - 1 ? 0.26 : 0.10;
      this._playTone(f, dur, 'square', 0.18, this.sfxGain, null, i * 0.062, 0.003);
      this._playTone(f * 0.5, dur, 'triangle', 0.12, this.sfxGain, null, i * 0.062, 0.003);
    });
  }

  sfxGraze() {
    if (!this._canPlaySfx()) return;
    const now = this._nowMs();
    if (now - this._lastGrazeMs < 38) return;
    this._lastGrazeMs = now;

    this._playTone(1820, 0.036, 'sine', 0.09, this.sfxGain, 2650, 0, 0.002);
    this._playNoise(0.02, 7000, 3500, 0.05, this.sfxGain, 'highpass', 1.2);
  }

  destroy() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

export const audio = new SoundEngine();
