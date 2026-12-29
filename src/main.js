import './styles.css';
import {
  WEAPONS,
  SYNERGIES,
  DIFF_CONFIG,
  LAB_PRESETS,
  createDefaultLabSettings
} from './shared/config.js';
import { audio } from './shared/audio.js';
import { Salamander3DEngine } from './engine3d/game3d.js';

const STORAGE_LAB_KEY = 'salamander_xxi_lab_v1';
const STORAGE_BEST_KEY = 'salamander_xxi_best_v1';

const CAMERA_LABELS = {
  auto: '自动电影切镜',
  cockpit: '第一人称驾驶舱',
  chase: '3D 追尾视角',
  side: '2.5D 侧视视角',
  top: '2.5D 俯视视角'
};

const QUALITY_OPTIONS = [
  { id: 'low', label: '低（流畅）' },
  { id: 'medium', label: '中（均衡）' },
  { id: 'high', label: '高（推荐）' },
  { id: 'ultra', label: '极致（光效）' }
];

const WEAPON_SHORT_LABELS = [
  { id: 'pulse', label: '脉冲' },
  { id: 'laser', label: '激光' },
  { id: 'lightning', label: '闪电' },
  { id: 'blackhole', label: '黑洞' },
  { id: 'ripple', label: '波纹' }
];

const MECHANISM_TOGGLES = [
  { key: 'enableBarrelRoll', label: '桶滚弹反', desc: 'Shift / A 键无敌闪避并反弹敌弹' },
  { key: 'enableLockOn', label: '多目标锁敌导弹', desc: '按住右键 / K / LT 扫射锁定多目标齐射' },
  { key: 'enableEnemyLock', label: '敌方锁定预警', desc: '精英与 Boss 雷达锁定并发射追踪导弹' },
  { key: 'enableFlares', label: '热诱弹反制', desc: 'F / X 键释放金色干扰弹解除追踪锁定' },
  { key: 'enableSpecialWeapons', label: '5种特殊武器', desc: '1-5 / Q / E 实时切换 5 套 3D 主武器' },
  { key: 'enableRoguelite', label: '肉鸽3选1与组合技', desc: '过关 3 选 1 强化并解锁双词条羁绊技' },
  { key: 'enableBossParts', label: 'Boss多部位破坏', desc: '可单独击毁炮塔/装甲部位削弱 Boss' },
  { key: 'enableEscape', label: '基地自爆18秒逃生', desc: '击破核心后触发红警极速冲刺逃离' },
  { key: 'enableBulletTime', label: '黑白子弹时间', desc: 'Space / RB 触发黑白时停+全彩主角过载' }
];

const KONAMI_SEQ = [
  'ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight',
  'KeyB', 'KeyA'
];

function detectMobile() {
  if (typeof window === 'undefined') return false;
  return (
    (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
    window.innerWidth <= 860
  );
}

function loadSettings() {
  const defaults = createDefaultLabSettings(detectMobile());
  try {
    const raw = localStorage.getItem(STORAGE_LAB_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return { ...defaults, ...parsed };
    }
  } catch {
    // Ignore storage access errors (private browsing / sandbox)
  }
  return defaults;
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_LAB_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage write errors
  }
}

function loadBestScore() {
  try {
    const v = Number(localStorage.getItem(STORAGE_BEST_KEY) || 0);
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score) {
  try {
    localStorage.setItem(STORAGE_BEST_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage write errors
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatScore(num) {
  return Math.max(0, Math.floor(Number(num) || 0)).toLocaleString('en-US');
}

class SalamanderApp {
  constructor(rootEl) {
    this.rootEl = rootEl;
    this.settings = loadSettings();
    this.bestScore = loadBestScore();
    this.view = 'lobby'; // 'lobby' | 'game3d' | 'classic2d'
    this.modal = null; // null | 'lab' | 'buff' | 'pause' | 'gameover'
    this.labReturnModal = null;

    this.engine = null;
    this.audioBgm = true;
    this.audioSfx = true;
    this.gamepadCount = 0;

    this.buffDraftState = null;
    this.gameOverReport = null;
    this.bannerTimer = null;
    this.konamiIdx = 0;

    // Gamepad UI navigation state
    this.focusIdx = 0;
    this._gpPrev = { left: false, right: false, up: false, down: false, a: false, b: false, start: false };
    this._gpRaf = 0;

    // Pooled HUD refs
    this.dom = {};
    this.lockPool = [];
    this.incomingPool = [];
    this._lastBossKey = '';
    this._lastSynergyKey = '';
    this._lastWeaponIdx = -1;
    this._lastMobileAutoFire = null;

    this._buildShell();
    this._bindGlobalEvents();
    this._refreshGamepadCount();
    this.renderLobby();
    this._startGamepadMenuLoop();
  }

  _buildShell() {
    this.rootEl.innerHTML = `
      <div class="sx-root">
        <div class="sx-bg-grid"></div>
        <div class="sx-bg-scanlines"></div>

        <!-- LOBBY CONTAINER -->
        <section class="sx-lobby" id="sx-lobby-view"></section>

        <!-- CLASSIC 2D IFRAME CONTAINER -->
        <section class="sx-classic-wrapper sx-hidden" id="sx-classic-view">
          <div class="sx-classic-topbar">
            <div style="display:flex;align-items:center;gap:10px;">
              <button type="button" class="sx-btn sx-btn-amber" id="sx-classic-back">← 返回主大厅</button>
              <span class="sx-badge sx-badge-amber">经典 2D 怀旧版 · SALAMANDER v2</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" class="sx-btn sx-btn-ghost" id="sx-classic-to3d">🚀 切换次世代 3D</button>
              <button type="button" class="sx-btn sx-btn-ghost" id="sx-classic-fs">⛶ 全屏</button>
            </div>
          </div>
          <div id="sx-classic-mount" style="flex:1;display:flex;min-height:0;"></div>
        </section>

        <!-- 3D GAMEPLAY STAGE -->
        <section class="sx-game-stage sx-hidden" id="sx-game3d-view">
          <div class="sx-canvas-mount" id="sx-canvas-mount"></div>

          <!-- First-Person Cockpit / Chase Diegetic Reticle Overlay -->
          <div class="sx-cockpit-overlay sx-hidden" id="sx-cockpit-overlay">
            <div class="sx-reticle-center" id="sx-reticle-center">
              <div class="sx-horizon-ladder" id="sx-horizon-ladder">
                <div class="sx-pitch-row"><span class="sx-pitch-tick"></span><span class="sx-pitch-tick"></span></div>
                <div class="sx-pitch-row is-mid"><span class="sx-pitch-tick"></span><span class="sx-pitch-tick"></span></div>
                <div class="sx-pitch-row"><span class="sx-pitch-tick"></span><span class="sx-pitch-tick"></span></div>
              </div>
              <div class="sx-crosshair-ring"></div>
              <div class="sx-crosshair-dot"></div>
            </div>
          </div>

          <!-- 3D Projected Lock-On Diamonds & Incoming Missile Markers -->
          <div class="sx-lock-layer" id="sx-lock-layer"></div>

          <!-- Pulsing Crimson Enemy Lock-On Warning Frame -->
          <div class="sx-lock-warn-frame sx-hidden" id="sx-lock-warn-frame">
            <div class="sx-lock-warn-pill">
              <svg class="sx-lock-arc-svg" viewBox="0 0 36 36">
                <circle cx="18" cy="18" r="15" fill="none" stroke="rgba(244,63,94,0.28)" stroke-width="3.5" />
                <circle id="sx-lock-arc-fg" cx="18" cy="18" r="15" fill="none" stroke="#fb7185" stroke-width="3.5"
                  stroke-dasharray="94.25" stroke-dashoffset="94.25" stroke-linecap="round" />
              </svg>
              <div>
                <div class="sx-lock-warn-text" id="sx-lock-warn-text">⚠ MISSILE LOCK — 桶滚 / F热诱弹!</div>
                <div class="sx-lock-warn-sub" id="sx-lock-warn-sub">敌方雷达锁定中 · 立即闪避或释放热诱弹</div>
              </div>
            </div>
          </div>

          <!-- Main Diegetic HUD -->
          <div class="sx-hud" id="sx-hud">
            <div class="sx-hud-top">
              <div class="sx-hud-top-left">
                <div class="sx-hud-box">
                  <span class="sx-hud-brand">SALAMANDER XXI</span>
                  <span class="sx-hud-sector" id="sx-hud-sector">SECTOR 1 · 生物腔体</span>
                  <span class="sx-hud-cam-pill" id="sx-hud-cam">3D 追尾视角</span>
                </div>
                <span class="sx-hud-gamepad sx-hidden" id="sx-hud-gamepad">🎮 手柄已连接</span>
              </div>

              <div class="sx-hud-top-center">
                <div class="sx-hud-box sx-telemetry-strip">
                  <div class="sx-metric">
                    <label>SCORE</label>
                    <strong id="sx-hud-score">0</strong>
                  </div>
                  <div class="sx-metric is-combo">
                    <label>COMBO</label>
                    <strong id="sx-hud-combo">x1</strong>
                  </div>
                  <div class="sx-metric is-graze">
                    <label>GRAZE</label>
                    <strong id="sx-hud-graze">0</strong>
                  </div>
                </div>
              </div>

              <div class="sx-hud-top-right sx-hud-interactive">
                <div class="sx-hud-actions">
                  <button type="button" class="sx-hud-btn" id="sx-hud-btn-lab" title="玩法实验室">⚙ <span class="sx-hide-sm">玩法实验室</span></button>
                  <button type="button" class="sx-hud-btn" id="sx-hud-btn-cam" title="切换视角 (C)">📷 <span class="sx-hide-sm">切视角(C)</span></button>
                  <button type="button" class="sx-hud-btn" id="sx-hud-btn-fs" title="全屏">⛶ <span class="sx-hide-sm">全屏</span></button>
                  <button type="button" class="sx-hud-btn" id="sx-hud-btn-pause" title="暂停 (P/Esc)">⏸ <span class="sx-hide-sm">暂停</span></button>
                  <button type="button" class="sx-hud-btn" id="sx-hud-btn-lobby" title="返回大厅">↩ <span class="sx-hide-sm">大厅</span></button>
                </div>
              </div>
            </div>

            <!-- Boss Multi-Part Health Bar -->
            <div class="sx-boss-bar-wrap sx-hidden" id="sx-boss-wrap">
              <div class="sx-boss-head">
                <span class="sx-boss-name" id="sx-boss-name">BOSS</span>
                <span class="sx-boss-hp-num" id="sx-boss-hp-text">100%</span>
              </div>
              <div class="sx-boss-track">
                <div class="sx-boss-fill" id="sx-boss-fill"></div>
              </div>
              <div class="sx-boss-parts" id="sx-boss-parts"></div>
            </div>

            <!-- 18s Escape Countdown Banner -->
            <div class="sx-escape-banner sx-hidden" id="sx-escape-banner">
              <div class="sx-escape-title" id="sx-escape-title">⚠ REACTOR CRITICAL · 18.0s ESCAPE ⚠</div>
              <div class="sx-escape-sub">全速冲出坍塌防爆门 · 躲避落石与红警激光闸门!</div>
            </div>

            <!-- Noir Bullet Time Indicator -->
            <div class="sx-slowmo-badge sx-hidden" id="sx-slowmo-badge">⏱ NOIR OVERDRIVE · TIME DILATION</div>

            <!-- Cinematic Event Banner -->
            <div class="sx-event-banner" id="sx-event-banner">
              <h2 id="sx-banner-title"></h2>
              <p id="sx-banner-sub"></p>
            </div>

            <!-- Bottom 3D Tactical Console -->
            <div class="sx-hud-bottom">
              <div class="sx-status-cluster">
                <div class="sx-player-card" id="sx-p1-card">
                  <span class="sx-p-label" id="sx-p1-label">P1</span>
                  <div class="sx-pips" id="sx-p1-lives"></div>
                  <div class="sx-pips" id="sx-p1-shields"></div>
                  <span class="sx-badge" id="sx-p1-opts">OPT 0</span>
                </div>
                <div class="sx-player-card is-p2 sx-hidden" id="sx-p2-card">
                  <span class="sx-p-label">P2</span>
                  <div class="sx-pips" id="sx-p2-lives"></div>
                  <div class="sx-pips" id="sx-p2-shields"></div>
                  <span class="sx-badge sx-badge-amber" id="sx-p2-opts">OPT 0</span>
                </div>
                <div class="sx-synergy-strip" id="sx-synergy-strip"></div>
              </div>

              <!-- 5 Weapon Selector Pills -->
              <div class="sx-weapon-dock sx-hud-interactive" id="sx-weapon-dock">
                ${WEAPON_SHORT_LABELS.map((w, idx) => {
                  const cfg = WEAPONS[idx] || { color: '#38bdf8' };
                  return `<button type="button" class="sx-weapon-pill" data-weapon-slot="${idx}" style="--w-color:${cfg.color}">
                    <span class="sx-w-key">${idx + 1}</span>
                    <span>${w.label}</span>
                  </button>`;
                }).join('')}
              </div>

              <!-- Overdrive + Barrel Roll / Chaff Flare Badges -->
              <div class="sx-tactical-right">
                <div class="sx-cd-row">
                  <span class="sx-cd-badge" id="sx-cd-barrel">🌀 桶滚 READY</span>
                  <span class="sx-cd-badge is-ready-amber" id="sx-cd-flare">✨ 热诱弹 ×3</span>
                </div>
                <div class="sx-overdrive-box" id="sx-overdrive-box">
                  <div class="sx-overdrive-head">
                    <span>⏱ OVERDRIVE [SPACE]</span>
                    <span id="sx-overdrive-pct">0%</span>
                  </div>
                  <div class="sx-overdrive-track">
                    <div class="sx-overdrive-fill" id="sx-overdrive-fill"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Mobile 3D Touch Dock -->
          <div class="sx-mobile-dock" id="sx-mobile-dock">
            <div class="sx-touch-cluster">
              <button type="button" class="sx-touch-btn" data-mobile-action="nextWeapon">⚡<span>切武器</span></button>
              <button type="button" class="sx-touch-btn" data-mobile-action="toggleCockpit">📷<span>驾驶舱</span></button>
              <button type="button" class="sx-touch-btn is-amber" data-mobile-action="overdrive">⏱<span>时停</span></button>
            </div>
            <div style="display:flex;align-items:flex-end;gap:6px;">
              <button type="button" class="sx-touch-btn is-fire sx-hidden" id="sx-mobile-fire-btn" data-mobile-action="fire" data-hold="1">🔥<span>开火</span></button>
              <div class="sx-touch-cluster">
                <button type="button" class="sx-touch-btn is-crimson" data-mobile-action="lock" data-hold="1">🎯<span>锁敌</span></button>
                <button type="button" class="sx-touch-btn" data-mobile-action="barrelRoll">🌀<span>桶滚</span></button>
                <button type="button" class="sx-touch-btn is-amber" data-mobile-action="flare">✨<span>热诱弹</span></button>
              </div>
            </div>
          </div>
        </section>

        <!-- MODAL OVERLAY CONTAINER -->
        <div class="sx-modal-backdrop sx-hidden" id="sx-modal-backdrop"></div>
      </div>
    `;

    const q = (id) => this.rootEl.querySelector(id);
    this.dom = {
      lobbyView: q('#sx-lobby-view'),
      classicView: q('#sx-classic-view'),
      classicMount: q('#sx-classic-mount'),
      game3dView: q('#sx-game3d-view'),
      canvasMount: q('#sx-canvas-mount'),
      cockpitOverlay: q('#sx-cockpit-overlay'),
      horizonLadder: q('#sx-horizon-ladder'),
      lockLayer: q('#sx-lock-layer'),
      lockWarnFrame: q('#sx-lock-warn-frame'),
      lockArcFg: q('#sx-lock-arc-fg'),
      lockWarnText: q('#sx-lock-warn-text'),
      lockWarnSub: q('#sx-lock-warn-sub'),
      hudSector: q('#sx-hud-sector'),
      hudCam: q('#sx-hud-cam'),
      hudGamepad: q('#sx-hud-gamepad'),
      hudScore: q('#sx-hud-score'),
      hudCombo: q('#sx-hud-combo'),
      hudGraze: q('#sx-hud-graze'),
      bossWrap: q('#sx-boss-wrap'),
      bossName: q('#sx-boss-name'),
      bossHpText: q('#sx-boss-hp-text'),
      bossFill: q('#sx-boss-fill'),
      bossParts: q('#sx-boss-parts'),
      escapeBanner: q('#sx-escape-banner'),
      escapeTitle: q('#sx-escape-title'),
      slowmoBadge: q('#sx-slowmo-badge'),
      eventBanner: q('#sx-event-banner'),
      bannerTitle: q('#sx-banner-title'),
      bannerSub: q('#sx-banner-sub'),
      p1Label: q('#sx-p1-label'),
      p1Lives: q('#sx-p1-lives'),
      p1Shields: q('#sx-p1-shields'),
      p1Opts: q('#sx-p1-opts'),
      p2Card: q('#sx-p2-card'),
      p2Lives: q('#sx-p2-lives'),
      p2Shields: q('#sx-p2-shields'),
      p2Opts: q('#sx-p2-opts'),
      synergyStrip: q('#sx-synergy-strip'),
      weaponDock: q('#sx-weapon-dock'),
      cdBarrel: q('#sx-cd-barrel'),
      cdFlare: q('#sx-cd-flare'),
      overdriveBox: q('#sx-overdrive-box'),
      overdrivePct: q('#sx-overdrive-pct'),
      overdriveFill: q('#sx-overdrive-fill'),
      mobileDock: q('#sx-mobile-dock'),
      mobileFireBtn: q('#sx-mobile-fire-btn'),
      modalBackdrop: q('#sx-modal-backdrop')
    };

    // Classic 2D topbar buttons
    q('#sx-classic-back').addEventListener('click', () => this.showLobby());
    q('#sx-classic-to3d').addEventListener('click', () => {
      this.settings.mode = '3d';
      saveSettings(this.settings);
      this.launch3DGame();
    });
    q('#sx-classic-fs').addEventListener('click', () => this.toggleFullscreen());

    // HUD topbar buttons (blur on click so Space never re-activates buttons during combat)
    q('#sx-hud-btn-lab').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.openLabModal();
    });
    q('#sx-hud-btn-cam').addEventListener('click', (e) => {
      e.currentTarget.blur();
      if (this.engine && typeof this.engine.toggleCockpit === 'function') {
        this.engine.toggleCockpit();
      }
    });
    q('#sx-hud-btn-fs').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.toggleFullscreen();
    });
    q('#sx-hud-btn-pause').addEventListener('click', (e) => {
      e.currentTarget.blur();
      if (this.engine && typeof this.engine.togglePause === 'function') {
        this.engine.togglePause();
      }
    });
    q('#sx-hud-btn-lobby').addEventListener('click', (e) => {
      e.currentTarget.blur();
      this.showLobby();
    });

    // Backdrop click closes Lab or Pause cleanly
    this.dom.modalBackdrop.addEventListener('click', (e) => {
      if (e.target !== this.dom.modalBackdrop) return;
      if (this.modal === 'lab') this.closeLabModal();
      else if (this.modal === 'pause') this.resumeFromPause();
    });

    // Weapon selector pills
    this.dom.weaponDock.querySelectorAll('[data-weapon-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        btn.blur();
        const slot = Number(btn.dataset.weaponSlot);
        if (!this.engine || Number.isNaN(slot)) return;
        if (typeof this.engine.selectWeapon === 'function') {
          this.engine.selectWeapon(slot);
        } else if (typeof this.engine.triggerMobileAction === 'function') {
          this.engine.triggerMobileAction(`weapon${slot}`, true);
          setTimeout(() => this.engine?.triggerMobileAction?.(`weapon${slot}`, false), 60);
        }
      });
    });

    // Mobile 3D Touch Dock buttons
    this.dom.mobileDock.querySelectorAll('[data-mobile-action]').forEach((btn) => {
      const action = btn.dataset.mobileAction;
      const isHold = btn.dataset.hold === '1';

      const press = (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('is-pressed');
        if (this.engine && typeof this.engine.triggerMobileAction === 'function') {
          this.engine.triggerMobileAction(action, true);
        }
        if (!isHold) {
          setTimeout(() => {
            btn.classList.remove('is-pressed');
            if (this.engine && typeof this.engine.triggerMobileAction === 'function') {
              this.engine.triggerMobileAction(action, false);
            }
          }, 90);
        }
      };

      const release = (e) => {
        if (!isHold) return;
        e.preventDefault();
        e.stopPropagation();
        btn.classList.remove('is-pressed');
        if (this.engine && typeof this.engine.triggerMobileAction === 'function') {
          this.engine.triggerMobileAction(action, false);
        }
      };

      btn.addEventListener('pointerdown', press, { passive: false });
      btn.addEventListener('pointerup', release, { passive: false });
      btn.addEventListener('pointercancel', release, { passive: false });
      btn.addEventListener('pointerleave', (e) => {
        if (isHold && btn.classList.contains('is-pressed')) release(e);
      });
    });
  }

  _bindGlobalEvents() {
    window.addEventListener('gamepadconnected', () => this._refreshGamepadCount());
    window.addEventListener('gamepaddisconnected', () => this._refreshGamepadCount());

    window.addEventListener('keydown', (e) => {
      // Konami code in Lobby
      if (this.view === 'lobby' && !this.modal) {
        if (e.code === KONAMI_SEQ[this.konamiIdx]) {
          this.konamiIdx += 1;
          if (this.konamiIdx >= KONAMI_SEQ.length) {
            this.konamiIdx = 0;
            this.activateKonami();
          }
        } else {
          this.konamiIdx = e.code === KONAMI_SEQ[0] ? 1 : 0;
        }
      }

      // Buff draft 1 / 2 / 3 quick select
      if (this.modal === 'buff' && this.buffDraftState) {
        if (e.code === 'Digit1' || e.code === 'Numpad1') {
          e.preventDefault();
          this._selectBuffByIndex(0);
          return;
        }
        if (e.code === 'Digit2' || e.code === 'Numpad2') {
          e.preventDefault();
          this._selectBuffByIndex(1);
          return;
        }
        if (e.code === 'Digit3' || e.code === 'Numpad3') {
          e.preventDefault();
          this._selectBuffByIndex(2);
          return;
        }
      }

      // Escape closes Lab modal or resumes Pause modal
      if (e.code === 'Escape') {
        if (this.modal === 'lab') {
          e.preventDefault();
          this.closeLabModal();
        } else if (this.modal === 'pause') {
          e.preventDefault();
          this.resumeFromPause();
        }
        return;
      }

      // Arrow / Enter modal navigation
      if (this.modal && (this.modal === 'buff' || this.modal === 'pause' || this.modal === 'gameover')) {
        if (e.code === 'ArrowRight' || e.code === 'ArrowDown' || e.code === 'KeyD' || e.code === 'KeyS') {
          e.preventDefault();
          this._moveModalFocus(1);
        } else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp' || e.code === 'KeyA' || e.code === 'KeyW') {
          e.preventDefault();
          this._moveModalFocus(-1);
        } else if (e.code === 'Enter' || e.code === 'Space') {
          const items = this._getModalFocusable();
          if (items[this.focusIdx]) {
            e.preventDefault();
            items[this.focusIdx].click();
          }
        }
      }
    });
  }

  _refreshGamepadCount() {
    let count = 0;
    try {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      for (let i = 0; i < pads.length; i += 1) {
        if (pads[i] && pads[i].connected) count += 1;
      }
    } catch {
      count = 0;
    }
    this.gamepadCount = count;
    if (this.dom.hudGamepad) {
      this.dom.hudGamepad.classList.toggle('sx-hidden', count <= 0);
    }
    const lobbyPad = this.rootEl.querySelector('#sx-lobby-gamepad');
    if (lobbyPad) {
      lobbyPad.classList.toggle('sx-hidden', count <= 0);
    }
  }

  _startGamepadMenuLoop() {
    const tick = () => {
      this._gpRaf = requestAnimationFrame(tick);
      if (this.view === 'game3d' && !this.modal) return;

      let pad = null;
      try {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        for (let i = 0; i < pads.length; i += 1) {
          if (pads[i] && pads[i].connected) {
            pad = pads[i];
            break;
          }
        }
      } catch {
        pad = null;
      }
      if (!pad) return;

      const axX = pad.axes?.[0] || 0;
      const axY = pad.axes?.[1] || 0;
      const left = axX < -0.55 || !!pad.buttons?.[14]?.pressed;
      const right = axX > 0.55 || !!pad.buttons?.[15]?.pressed;
      const up = axY < -0.55 || !!pad.buttons?.[12]?.pressed;
      const down = axY > 0.55 || !!pad.buttons?.[13]?.pressed;
      const a = !!pad.buttons?.[0]?.pressed;
      const b = !!pad.buttons?.[1]?.pressed;
      const start = !!pad.buttons?.[9]?.pressed;

      const edge = (cur, prev) => cur && !prev;

      if (this.modal) {
        if (edge(right, this._gpPrev.right) || edge(down, this._gpPrev.down)) {
          this._moveModalFocus(1);
        } else if (edge(left, this._gpPrev.left) || edge(up, this._gpPrev.up)) {
          this._moveModalFocus(-1);
        } else if (edge(a, this._gpPrev.a)) {
          const items = this._getModalFocusable();
          if (items[this.focusIdx]) items[this.focusIdx].click();
        } else if (edge(b, this._gpPrev.b) || edge(start, this._gpPrev.start)) {
          if (this.modal === 'lab') this.closeLabModal();
          else if (this.modal === 'pause') this.resumeFromPause();
        }
      } else if (this.view === 'lobby') {
        if (edge(start, this._gpPrev.start) || edge(a, this._gpPrev.a)) {
          this.launch3DGame();
        }
      }

      this._gpPrev = { left, right, up, down, a, b, start };
    };
    this._gpRaf = requestAnimationFrame(tick);
  }

  _getModalFocusable() {
    if (!this.dom.modalBackdrop || this.dom.modalBackdrop.classList.contains('sx-hidden')) {
      return [];
    }
    return Array.from(this.dom.modalBackdrop.querySelectorAll('[data-nav-item="1"]'));
  }

  _applyModalFocus() {
    const items = this._getModalFocusable();
    items.forEach((el, idx) => {
      el.classList.toggle('is-focused', idx === this.focusIdx);
    });
  }

  _moveModalFocus(delta) {
    const items = this._getModalFocusable();
    if (!items.length) return;
    this.focusIdx = (this.focusIdx + delta + items.length) % items.length;
    this._applyModalFocus();
  }

  toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    } catch {
      // Fullscreen not available in sandbox/iOS
    }
  }

  activateKonami() {
    audio.init();
    this.settings.konami = !this.settings.konami;
    saveSettings(this.settings);
    audio.sfxKonami?.();
    this.renderLobby();
  }

  _getPresetLabel() {
    const p = this.settings.preset;
    if (p === 'standard') return '标准平衡';
    if (p === 'musou') return '爽游无双';
    if (p === 'danmaku') return '硬核弹幕';
    return '自定义规则';
  }

  _countEnabledMechanisms() {
    return MECHANISM_TOGGLES.reduce((acc, m) => acc + (this.settings[m.key] ? 1 : 0), 0);
  }

  /* =========================================================================
   * 1. DUAL-MODE LAUNCH LOBBY
   * ========================================================================= */
  renderLobby() {
    const s = this.settings;
    const enabledMechCount = this._countEnabledMechanisms();
    const ship1Selected = s.p1Ship === 'vic_viper';
    const ship2Selected = s.p1Ship === 'lord_british';

    this.dom.lobbyView.innerHTML = `
      <header class="sx-lobby-header">
        <div class="sx-brand">
          <div class="sx-brand-emblem">
            <svg width="24" height="24" viewBox="0 0 32 32" fill="none">
              <polygon points="29,16 9,5 14,16 9,27" fill="#38bdf8"/>
              <polygon points="12,16 3,11 6,16 3,21" fill="#f59e0b"/>
            </svg>
          </div>
          <div>
            <h1 class="sx-brand-title">SALAMANDER <span>XXI</span></h1>
            <div class="sx-brand-sub">NEXT-GEN 3D SPACE INTERCEPTOR · TACTICAL COMMAND BRIDGE</div>
          </div>
        </div>

        <div class="sx-mode-switcher" role="tablist" aria-label="游戏模式切换">
          <button type="button" class="sx-mode-tab is-active" data-mode="3d" id="sx-tab-3d">
            🚀 次世代 3D 模式 <span class="sx-badge">主推</span>
          </button>
          <button type="button" class="sx-mode-tab" data-mode="2d" id="sx-tab-2d">
            🕹 经典 2D 怀旧版
          </button>
        </div>

        <div class="sx-header-utils">
          <span class="sx-hud-gamepad ${this.gamepadCount > 0 ? '' : 'sx-hidden'}" id="sx-lobby-gamepad">🎮 手柄已连接</span>
          <button type="button" class="sx-btn sx-btn-ghost" id="sx-lobby-audio">${this.audioBgm ? '🔊 音效开' : '🔇 静音'}</button>
          <button type="button" class="sx-btn sx-btn-ghost" id="sx-lobby-fs">⛶ 全屏</button>
        </div>
      </header>

      <div class="sx-lobby-body">
        <!-- LEFT: MISSION BRIEF & SHIP TELEMETRY -->
        <div class="sx-panel sx-panel-scroll">
          <div class="sx-hero-banner">
            <div class="sx-hero-kicker">THREE.JS PBR · 4-PERSPECTIVE COMBAT ENGINE</div>
            <h2 class="sx-hero-title">深空拦截 · 驾驶舱立体空战</h2>
            <p class="sx-hero-desc">
              次世代 PBR 金属战机建模、4 视角动态无缝切镜（含第一人称装甲驾驶舱）、5 套差异化 3D 主武器、多目标追踪齐射、桶滚弹反、热诱弹反制与黑白全彩子弹时间过载。
            </p>
          </div>

          <div class="sx-section-label">
            <span>出击战机档案 · HANGAR</span>
            <span>${s.players === 2 ? '2P 双机编队出击' : '1P 单机任务'}</span>
          </div>
          <div class="sx-ship-showcase">
            <div class="sx-ship-spec ${ship1Selected || s.players === 2 ? 'is-selected' : ''}" data-pick-ship="vic_viper" style="cursor:pointer;">
              <div class="sx-ship-head">
                <span class="sx-ship-name" style="color:#38bdf8;">VIC VIPER · 苍蓝</span>
                <span class="sx-badge">P1 主力</span>
              </div>
              <div class="sx-ship-meta">双叉超空间截击机 · 高速矢量推进 · 精准聚焦火力与灵巧滚筒机动。</div>
            </div>
            <div class="sx-ship-spec is-amber ${ship2Selected || s.players === 2 ? 'is-selected' : ''}" data-pick-ship="lord_british" style="cursor:pointer;">
              <div class="sx-ship-head">
                <span class="sx-ship-name" style="color:#fbbf24;">LORD BRITISH · 赤金</span>
                <span class="sx-badge sx-badge-amber">${s.players === 2 ? 'P2 僚机' : '可选'}</span>
              </div>
              <div class="sx-ship-meta">双尾重装突击舰 · 强化能量护盾核心 · 广域重炮与多目标锁敌专精。</div>
            </div>
          </div>

          <div class="sx-section-label"><span>核心战术系统 · SYSTEMS</span></div>
          <div class="sx-feature-grid">
            <div class="sx-feature-tile">
              <strong>📷 第一人称驾驶舱</strong>
              <span>按 C / 右摇杆按下随时切入 3D 驾驶舱，雷达锁敌菱形准星实时投影。</span>
            </div>
            <div class="sx-feature-tile">
              <strong>🎯 锁敌齐射 & 警报反制</strong>
              <span>按住右键/K/LT 扫射最多 8 目标齐射；遇红警锁定按 Shift 桶滚弹反或 F 释放热诱弹。</span>
            </div>
            <div class="sx-feature-tile">
              <strong>⏱ 黑白子弹时间</strong>
              <span>擦弹与击破充能，按 Space 冻结黑白世界，全彩主角与光束穿梭收割。</span>
            </div>
            <div class="sx-feature-tile">
              <strong>💥 多部位 Boss & 18秒逃生</strong>
              <span>击毁 Boss 炮塔装甲削弱弹幕，核心熔毁后触发 18 秒红警极限逃生！</span>
            </div>
          </div>

          <div class="sx-controls-strip">
            <span><kbd class="sx-kbd">WASD</kbd> 机动</span>
            <span><kbd class="sx-kbd">左键/J/RT</kbd> 手动开火</span>
            <span><kbd class="sx-kbd">右键/K/LT</kbd> 按住锁敌</span>
            <span><kbd class="sx-kbd">1-5/Q/E</kbd> 5种武器</span>
            <span><kbd class="sx-kbd">Shift</kbd> 桶滚弹反</span>
            <span><kbd class="sx-kbd">F</kbd> 热诱弹</span>
            <span><kbd class="sx-kbd">Space</kbd> 子弹时间</span>
            <span><kbd class="sx-kbd">C</kbd> 驾驶舱</span>
          </div>
        </div>

        <!-- RIGHT: QUICK CONFIG & LAUNCH DECK -->
        <div class="sx-panel sx-panel-scroll sx-panel-launch">
          <div class="sx-config-group">
            <div class="sx-section-label"><span>出击人数 · PLAYERS</span></div>
            <div class="sx-seg-grid sx-seg-2">
              <button type="button" class="sx-pill ${s.players === 1 ? 'is-active' : ''}" data-set-players="1">
                1P 单人出击 <small>自由选择苍蓝 / 赤金战机</small>
              </button>
              <button type="button" class="sx-pill is-amber ${s.players === 2 ? 'is-active' : ''}" data-set-players="2">
                2P 同屏双打 <small>WASD + 方向键 / 双手柄协同</small>
              </button>
            </div>
          </div>

          <div class="sx-config-group ${s.players === 2 ? 'sx-hidden' : ''}" id="sx-ship-selector-row">
            <div class="sx-section-label"><span>1P 机体选择 · STARFIGHTER</span></div>
            <div class="sx-seg-grid sx-seg-2">
              <button type="button" class="sx-pill ${ship1Selected ? 'is-active' : ''}" data-set-ship="vic_viper">
                Vic Viper 苍蓝 <small>高速精准截击型</small>
              </button>
              <button type="button" class="sx-pill is-amber ${ship2Selected ? 'is-active' : ''}" data-set-ship="lord_british">
                Lord British 赤金 <small>重装突击火力型</small>
              </button>
            </div>
          </div>

          <div class="sx-config-group">
            <div class="sx-section-label"><span>起始视角模式 · CAMERA</span></div>
            <div class="sx-seg-grid sx-seg-4">
              <button type="button" class="sx-pill ${s.cameraMode === 'auto' ? 'is-active' : ''}" data-set-cam="auto">
                自动电影切镜 <small>动态多视角</small>
              </button>
              <button type="button" class="sx-pill ${s.cameraMode === 'cockpit' ? 'is-active' : ''}" data-set-cam="cockpit">
                第一人称驾驶舱 <small>沉浸座舱</small>
              </button>
              <button type="button" class="sx-pill ${s.cameraMode === 'chase' ? 'is-active' : ''}" data-set-cam="chase">
                3D 追尾 <small>立体纵深</small>
              </button>
              <button type="button" class="sx-pill ${s.cameraMode === 'side' ? 'is-active' : ''}" data-set-cam="side">
                2.5D 侧视 <small>经典横版</small>
              </button>
            </div>
          </div>

          <div class="sx-config-group">
            <div class="sx-section-label"><span>作战难度 · DIFFICULTY</span></div>
            <div class="sx-seg-grid sx-seg-4">
              ${['story', 'normal', 'arcade', 'hell'].map((dKey) => {
                const cfg = DIFF_CONFIG[dKey];
                return `<button type="button" class="sx-pill ${dKey === 'hell' ? 'is-amber' : ''} ${s.diff === dKey ? 'is-active' : ''}" data-set-diff="${dKey}">
                  ${cfg.label} <small>${cfg.startLives}命 / ${cfg.startShield}盾</small>
                </button>`;
              }).join('')}
            </div>
          </div>

          <div class="sx-lab-summary">
            <div class="sx-lab-summary-text">
              <strong>⚙ 玩法实验室 · ${escapeHtml(this._getPresetLabel())}</strong><br/>
              已启用 ${enabledMechCount}/${MECHANISM_TOGGLES.length} 项战术机制 · 射击：${s.autoFire ? '自动连射' : '手动开火'} · 画质：${s.quality.toUpperCase()}
            </div>
            <button type="button" class="sx-btn sx-btn-amber" id="sx-open-lab-btn">⚙ 玩法实验室（自定义规则）</button>
          </div>

          <div class="sx-launch-actions">
            <div class="sx-launch-row">
              <button type="button" class="sx-btn sx-btn-primary sx-launch-cta" id="sx-launch-3d-btn">
                🚀 启动出击 · LAUNCH MISSION
              </button>
              <button type="button" class="sx-btn ${s.konami ? 'sx-btn-amber' : 'sx-btn-ghost'}" id="sx-konami-btn" title="输入上上下下左右左右BA或点击触发">
                ★ 30命秘籍${s.konami ? ' [已激活]' : ''}
              </button>
            </div>
            <div class="sx-sub-actions">
              <span class="sx-best-score">HIGH SCORE <strong>${formatScore(this.bestScore)}</strong></span>
              <span style="font-size:11.5px;color:var(--text-muted);">支持键鼠 · 手柄震动 · 触屏拖控</span>
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind lobby events
    this.dom.lobbyView.querySelector('#sx-tab-3d')?.addEventListener('click', () => {
      this.settings.mode = '3d';
      saveSettings(this.settings);
    });
    this.dom.lobbyView.querySelector('#sx-tab-2d')?.addEventListener('click', () => {
      this.launchClassic2D();
    });
    this.dom.lobbyView.querySelector('#sx-lobby-audio')?.addEventListener('click', () => {
      audio.init();
      this.audioBgm = !this.audioBgm;
      this.audioSfx = this.audioBgm;
      audio.setBgm(this.audioBgm);
      audio.setSfx(this.audioSfx);
      this.renderLobby();
    });
    this.dom.lobbyView.querySelector('#sx-lobby-fs')?.addEventListener('click', () => this.toggleFullscreen());

    this.dom.lobbyView.querySelectorAll('[data-set-players]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.players = Number(btn.dataset.setPlayers);
        saveSettings(this.settings);
        this.renderLobby();
      });
    });

    const pickShip = (shipId) => {
      this.settings.p1Ship = shipId;
      saveSettings(this.settings);
      this.renderLobby();
    };
    this.dom.lobbyView.querySelectorAll('[data-set-ship]').forEach((btn) => {
      btn.addEventListener('click', () => pickShip(btn.dataset.setShip));
    });
    this.dom.lobbyView.querySelectorAll('[data-pick-ship]').forEach((el) => {
      el.addEventListener('click', () => {
        if (this.settings.players === 1) pickShip(el.dataset.pickShip);
      });
    });

    this.dom.lobbyView.querySelectorAll('[data-set-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.cameraMode = btn.dataset.setCam;
        saveSettings(this.settings);
        this.renderLobby();
      });
    });

    this.dom.lobbyView.querySelectorAll('[data-set-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const diff = btn.dataset.setDiff;
        const cfg = DIFF_CONFIG[diff];
        this.settings.diff = diff;
        if (cfg) {
          this.settings.startLives = cfg.startLives;
          this.settings.startShield = cfg.startShield;
        }
        this.settings.preset = 'custom';
        saveSettings(this.settings);
        this.renderLobby();
      });
    });

    this.dom.lobbyView.querySelector('#sx-open-lab-btn')?.addEventListener('click', () => this.openLabModal());
    this.dom.lobbyView.querySelector('#sx-launch-3d-btn')?.addEventListener('click', () => this.launch3DGame());
    this.dom.lobbyView.querySelector('#sx-konami-btn')?.addEventListener('click', () => this.activateKonami());
  }

  /* =========================================================================
   * VIEW TRANSITIONS (LOBBY / CLASSIC 2D / NEXT-GEN 3D)
   * ========================================================================= */
  showLobby() {
    this._destroyEngine();
    this._unmountClassic();
    this.closeAllModals();
    this.view = 'lobby';
    this.dom.classicView.classList.add('sx-hidden');
    this.dom.game3dView.classList.add('sx-hidden');
    this.dom.lobbyView.classList.remove('sx-hidden');
    audio.setBulletTime?.(false);
    audio.setTheme?.('title');
    this.renderLobby();
  }

  launchClassic2D() {
    this._destroyEngine();
    this.closeAllModals();
    audio.setBgm?.(false);
    this.view = 'classic2d';
    this.dom.lobbyView.classList.add('sx-hidden');
    this.dom.game3dView.classList.add('sx-hidden');
    this.dom.classicView.classList.remove('sx-hidden');

    this.dom.classicMount.innerHTML = '';
    const iframe = document.createElement('iframe');
    iframe.className = 'sx-classic-frame';
    iframe.src = './classic.html';
    iframe.title = 'SALAMANDER XXI 经典 2D 怀旧版';
    iframe.allow = 'autoplay; fullscreen; gamepad';
    this.dom.classicMount.appendChild(iframe);
  }

  _unmountClassic() {
    if (this.dom.classicMount) {
      this.dom.classicMount.innerHTML = '';
    }
    audio.setBgm?.(this.audioBgm);
  }

  launch3DGame() {
    this._unmountClassic();
    this.closeAllModals();
    this._destroyEngine();

    audio.init();
    audio.setBgm(this.audioBgm);
    audio.setSfx(this.audioSfx);

    this.view = 'game3d';
    this.dom.lobbyView.classList.add('sx-hidden');
    this.dom.classicView.classList.add('sx-hidden');
    this.dom.game3dView.classList.remove('sx-hidden');
    this._resetHudVisuals();
    this._syncMobileFireButton();

    try {
      this.engine = new Salamander3DEngine(this.dom.canvasMount, {
        onHudUpdate: (hud) => this._updateHud(hud),
        onBuffDraft: (choices, activeBuffs, activeSynergies, sector) => {
          this.openBuffDraftModal(choices, activeBuffs, activeSynergies, sector);
        },
        onGameOver: (report) => this.openGameOverModal(report),
        onBanner: (title, subtitle, tone) => this.showBanner(title, subtitle, tone),
        onPauseChange: (paused) => {
          if (paused && !this.modal && this.view === 'game3d') {
            this.openPauseModal();
          } else if (!paused && this.modal === 'pause') {
            this.closeAllModals();
          }
        }
      });
      this.engine.startMission({ ...this.settings });
    } catch (err) {
      console.error('Failed to initialize Salamander3DEngine:', err);
      this.showBanner('3D 引擎初始化失败', String(err?.message || err), 'danger');
    }
  }

  _destroyEngine() {
    if (this.engine) {
      try {
        this.engine.destroy?.();
      } catch (err) {
        console.error('Engine destroy error:', err);
      }
      this.engine = null;
    }
    if (this.dom.canvasMount) {
      this.dom.canvasMount.innerHTML = '';
    }
  }

  _syncMobileFireButton() {
    if (!this.dom.mobileFireBtn) return;
    const showManualFire = !this.settings.autoFire;
    this.dom.mobileFireBtn.classList.toggle('sx-hidden', !showManualFire);
    this._lastMobileAutoFire = this.settings.autoFire;
  }

  _resetHudVisuals() {
    this._lastBossKey = '';
    this._lastSynergyKey = '';
    this._lastWeaponIdx = -1;
    this.dom.bossWrap.classList.add('sx-hidden');
    this.dom.escapeBanner.classList.add('sx-hidden');
    this.dom.slowmoBadge.classList.add('sx-hidden');
    this.dom.lockWarnFrame.classList.add('sx-hidden');
    this.dom.cockpitOverlay.classList.add('sx-hidden');
    this.dom.lockLayer.innerHTML = '';
    this.lockPool = [];
    this.incomingPool = [];
  }

  showBanner(title, subtitle = '', tone = 'info') {
    if (!this.dom.eventBanner) return;
    clearTimeout(this.bannerTimer);
    this.dom.bannerTitle.textContent = title || '';
    this.dom.bannerSub.textContent = subtitle || '';
    this.dom.eventBanner.className = `sx-event-banner is-visible tone-${tone || 'info'}`;
    this.bannerTimer = setTimeout(() => {
      this.dom.eventBanner?.classList.remove('is-visible');
    }, 2600);
  }

  /* =========================================================================
   * 3. REAL-TIME 3D DIEGETIC HUD UPDATER
   * ========================================================================= */
  _updateHud(hud) {
    if (!hud || this.view !== 'game3d') return;

    const score = Number(hud.score) || 0;
    if (score > this.bestScore) {
      this.bestScore = Math.floor(score);
      saveBestScore(this.bestScore);
    }

    this.dom.hudScore.textContent = formatScore(score);
    this.dom.hudCombo.textContent = `x${Math.max(1, Math.floor(Number(hud.combo) || 1))}`;
    this.dom.hudGraze.textContent = String(Math.max(0, Math.floor(Number(hud.graze) || 0)));

    const sectorNum = hud.sector || 1;
    const biomeLabel = hud.biomeShort || hud.biomeName || '深空星域';
    this.dom.hudSector.textContent = `SECTOR ${sectorNum} · ${biomeLabel}`;

    const camKey = hud.cameraMode || 'chase';
    this.dom.hudCam.textContent = CAMERA_LABELS[camKey] || camKey.toUpperCase();

    const gpCount = typeof hud.gamepadCount === 'number' ? hud.gamepadCount : this.gamepadCount;
    this.dom.hudGamepad.classList.toggle('sx-hidden', gpCount <= 0);

    // Cockpit / Chase Diegetic Reticle Overlay
    const showReticle = camKey === 'cockpit' || camKey === 'chase';
    this.dom.cockpitOverlay.classList.toggle('sx-hidden', !showReticle);
    if (showReticle && this.dom.horizonLadder) {
      const rollDeg = Math.max(-28, Math.min(28, Number(hud.roll || hud.crosshair?.roll || 0) * 28));
      const pitchPx = Math.max(-26, Math.min(26, Number(hud.pitch || hud.crosshair?.pitch || 0) * 24));
      this.dom.horizonLadder.style.transform = `translateY(${pitchPx.toFixed(1)}px) rotate(${rollDeg.toFixed(1)}deg)`;
    }

    // 3D-Projected Lock-On Diamonds & Incoming Missile Markers
    this._renderLockReticles(hud.lockReticles || [], hud.lockWarning?.screenMarkers || []);

    // Enemy Missile Lock-On Warning Frame & Progress Arc
    const warn = hud.lockWarning;
    const warnActive = !!(warn && (warn.active || warn.incomingCount > 0));
    this.dom.lockWarnFrame.classList.toggle('sx-hidden', !warnActive);
    if (warnActive) {
      const progress = Math.max(0, Math.min(1, Number(warn.progress) || (warn.incomingCount > 0 ? 1 : 0)));
      const circ = 94.25;
      this.dom.lockArcFg.style.strokeDashoffset = (circ * (1 - progress)).toFixed(2);
      if (warn.incomingCount > 0) {
        this.dom.lockWarnText.textContent = `⚠ INCOMING MISSILE ×${warn.incomingCount} — 桶滚 / F热诱弹!`;
        this.dom.lockWarnSub.textContent = '追踪导弹逼近 · Shift 桶滚反弹 / F 释放热诱弹 / 击落导弹!';
      } else {
        this.dom.lockWarnText.textContent = '⚠ MISSILE LOCK — 桶滚 / F热诱弹!';
        this.dom.lockWarnSub.textContent = `敌方火控锁定 ${Math.round(progress * 100)}% · 准备反制`;
      }
    }

    // 18s Escape Countdown Banner
    const escActive = !!hud.escapeActive;
    this.dom.escapeBanner.classList.toggle('sx-hidden', !escActive);
    if (escActive) {
      const t = Math.max(0, Number(hud.escapeTimer) || 0);
      this.dom.escapeTitle.textContent = `⚠ REACTOR CRITICAL · ${t.toFixed(1)}s ESCAPE ⚠`;
    }

    // Noir Bullet Time Badge
    this.dom.slowmoBadge.classList.toggle('sx-hidden', !hud.slowMoActive);

    // Boss Multi-Part Health Bar
    const boss = hud.boss;
    if (boss && boss.maxHp > 0) {
      this.dom.bossWrap.classList.remove('sx-hidden');
      this.dom.bossName.textContent = boss.name || 'SECTOR BOSS';
      const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
      this.dom.bossFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      this.dom.bossHpText.textContent = `${Math.ceil(ratio * 100)}%`;

      const parts = Array.isArray(boss.parts) ? boss.parts : [];
      const partsKey = parts.map((p) => `${p.id}:${p.destroyed ? 0 : Math.ceil((p.hp / (p.maxHp || 1)) * 10)}`).join('|');
      if (partsKey !== this._lastBossKey) {
        this._lastBossKey = partsKey;
        this.dom.bossParts.innerHTML = parts
          .map((p) => {
            const pct = p.maxHp > 0 ? Math.max(0, Math.round((p.hp / p.maxHp) * 100)) : 0;
            return `<span class="sx-boss-part-pill ${p.destroyed ? 'is-broken' : ''}">
              ${escapeHtml(p.name || p.id)} ${p.destroyed ? 'DESTROYED' : `${pct}%`}
            </span>`;
          })
          .join('');
      }
    } else {
      this.dom.bossWrap.classList.add('sx-hidden');
    }

    // Player 1 & Player 2 Status Pips
    const p1 = hud.p1;
    if (p1) {
      this.dom.p1Label.textContent = p1.ship === 'lord_british' ? 'P1 · 赤金' : 'P1 · 苍蓝';
      this._renderPips(this.dom.p1Lives, p1.lives || 0, 'life');
      this._renderPips(this.dom.p1Shields, p1.shield || 0, 'shield', p1.maxShield || Math.max(2, p1.shield || 0));
      this.dom.p1Opts.textContent = `OPT ${p1.options || 0}`;

      // Active Weapon Highlight & Special Weapons lock state
      const wIdx =
        typeof p1.weaponIdx === 'number'
          ? p1.weaponIdx
          : Math.max(0, WEAPONS.findIndex((w) => w.id === p1.weaponId));
      const specKey = `${wIdx}:${this.settings.enableSpecialWeapons ? 1 : 0}`;
      if (specKey !== this._lastWeaponIdx) {
        this._lastWeaponIdx = specKey;
        this.dom.weaponDock.querySelectorAll('[data-weapon-slot]').forEach((btn) => {
          const slot = Number(btn.dataset.weaponSlot);
          btn.classList.toggle('is-active', slot === wIdx);
          btn.classList.toggle('is-locked', slot > 0 && !this.settings.enableSpecialWeapons);
        });
      }

      // Barrel Roll & Chaff Flare Cooldown Badges
      const barrelCd = Number(p1.barrelCd) || 0;
      this.dom.cdBarrel.classList.toggle('is-cooling', barrelCd > 0.05 || !this.settings.enableBarrelRoll);
      this.dom.cdBarrel.textContent = !this.settings.enableBarrelRoll
        ? '🌀 桶滚 OFF'
        : barrelCd > 0.05
          ? `🌀 桶滚 ${barrelCd.toFixed(1)}s`
          : '🌀 桶滚 READY';

      const flareCd = Number(p1.flareCd) || 0;
      const flareAmmo = typeof p1.flareAmmo === 'number' ? p1.flareAmmo : null;
      this.dom.cdFlare.classList.toggle('is-cooling', flareCd > 0.05 || !this.settings.enableFlares);
      if (!this.settings.enableFlares) {
        this.dom.cdFlare.textContent = '✨ 热诱弹 OFF';
      } else if (flareCd > 0.05) {
        this.dom.cdFlare.textContent = `✨ 热诱弹 ${flareCd.toFixed(1)}s`;
      } else {
        this.dom.cdFlare.textContent = flareAmmo !== null ? `✨ 热诱弹 ×${flareAmmo}` : '✨ 热诱弹 READY';
      }

      // Synergies Strip
      const syns = Array.isArray(p1.synergies) ? p1.synergies : [];
      const synKey = syns.join(',');
      if (synKey !== this._lastSynergyKey) {
        this._lastSynergyKey = synKey;
        this.dom.synergyStrip.innerHTML = syns
          .map((id) => {
            const syn = SYNERGIES.find((item) => item.id === id);
            if (!syn) return '';
            return `<span class="sx-synergy-chip">${syn.icon} ${escapeHtml(syn.name.split('·')[0].trim())}</span>`;
          })
          .join('');
      }
    }

    if (hud.p2) {
      this.dom.p2Card.classList.remove('sx-hidden');
      this._renderPips(this.dom.p2Lives, hud.p2.lives || 0, 'life');
      this._renderPips(this.dom.p2Shields, hud.p2.shield || 0, 'shield', hud.p2.maxShield || 2);
      this.dom.p2Opts.textContent = `OPT ${hud.p2.options || 0}`;
    } else {
      this.dom.p2Card.classList.add('sx-hidden');
    }

    // Overdrive Gauge
    const od = Math.max(0, Math.min(100, Number(hud.overdrive) || 0));
    this.dom.overdrivePct.textContent = `${Math.floor(od)}%`;
    this.dom.overdriveFill.style.width = `${od.toFixed(1)}%`;
    this.dom.overdriveBox.classList.toggle('is-ready', od >= 35 && this.settings.enableBulletTime);

    if (this._lastMobileAutoFire !== this.settings.autoFire) {
      this._syncMobileFireButton();
    }
  }

  _renderPips(container, count, kind, maxCount = 0) {
    const safeCount = Math.max(0, Math.min(30, Math.floor(count)));
    const key = `${kind}:${safeCount}:${maxCount}`;
    if (container.dataset.pipKey === key) return;
    container.dataset.pipKey = key;

    if (kind === 'life') {
      if (safeCount > 8) {
        container.innerHTML = `<span class="sx-pip-life"></span><span style="font-family:var(--font-mono);font-size:11px;font-weight:800;color:#7dd3fc;">×${safeCount}</span>`;
      } else {
        container.innerHTML = Array.from({ length: safeCount }, () => '<span class="sx-pip-life"></span>').join('');
      }
    } else {
      const total = Math.max(safeCount, Math.min(8, Math.floor(maxCount)));
      let html = '';
      for (let i = 0; i < total; i += 1) {
        html += `<span class="sx-pip-shield ${i < safeCount ? '' : 'is-empty'}"></span>`;
      }
      container.innerHTML = html;
    }
  }

  _renderLockReticles(reticles, incomingMarkers) {
    const layer = this.dom.lockLayer;
    while (this.lockPool.length < reticles.length) {
      const el = document.createElement('div');
      el.className = 'sx-lock-diamond';
      el.innerHTML = '<span class="sx-lock-tag"></span>';
      layer.appendChild(el);
      this.lockPool.push(el);
    }
    for (let i = 0; i < this.lockPool.length; i += 1) {
      const el = this.lockPool[i];
      if (i < reticles.length) {
        const r = reticles[i];
        el.style.display = 'block';
        el.style.left = `${r.screenX}px`;
        el.style.top = `${r.screenY}px`;
        el.classList.toggle('is-boss', !!(r.isBoss || String(r.label || '').includes('BOSS')));
        el.firstChild.textContent = r.label || `LOCK ${i + 1}`;
      } else {
        el.style.display = 'none';
      }
    }

    while (this.incomingPool.length < incomingMarkers.length) {
      const el = document.createElement('div');
      el.className = 'sx-incoming-marker';
      layer.appendChild(el);
      this.incomingPool.push(el);
    }
    for (let i = 0; i < this.incomingPool.length; i += 1) {
      const el = this.incomingPool[i];
      if (i < incomingMarkers.length) {
        const m = incomingMarkers[i];
        el.style.display = 'block';
        el.style.left = `${m.screenX}px`;
        el.style.top = `${m.screenY}px`;
      } else {
        el.style.display = 'none';
      }
    }
  }

  /* =========================================================================
   * 2. 「玩法实验室（GAMEPLAY LAB）」FULL CUSTOMIZATION MODAL
   * ========================================================================= */
  openLabModal(returnToModal = null) {
    this.labReturnModal = returnToModal;
    if (this.view === 'game3d' && this.engine && !returnToModal) {
      this.engine.setPaused?.(true);
    }
    this.modal = 'lab';
    this.focusIdx = 0;
    this._renderLabModal();
  }

  _applyLabChange(patch, markCustom = true) {
    Object.assign(this.settings, patch);
    if (markCustom) {
      this.settings.preset = 'custom';
    }
    saveSettings(this.settings);
    this._syncMobileFireButton();
    if (this.engine && typeof this.engine.applyLabSettings === 'function') {
      this.engine.applyLabSettings({ ...this.settings });
    }
    if (this.view === 'lobby') {
      this.renderLobby();
    }
  }

  _applyPreset(presetId) {
    if (presetId === 'custom') {
      this.settings.preset = 'custom';
      saveSettings(this.settings);
      this._renderLabModal();
      return;
    }
    const preset = LAB_PRESETS[presetId];
    if (!preset) return;
    Object.assign(this.settings, preset.values, { preset: presetId });
    saveSettings(this.settings);
    this._syncMobileFireButton();
    if (this.engine && typeof this.engine.applyLabSettings === 'function') {
      this.engine.applyLabSettings({ ...this.settings });
    }
    if (this.view === 'lobby') {
      this.renderLobby();
    }
    this._renderLabModal();
  }

  _renderLabModal() {
    const s = this.settings;
    const presetCards = [
      { id: 'standard', label: '标准平衡', desc: LAB_PRESETS.standard.desc },
      { id: 'musou', label: '爽游无双', desc: LAB_PRESETS.musou.desc },
      { id: 'danmaku', label: '硬核弹幕', desc: LAB_PRESETS.danmaku.desc },
      { id: 'custom', label: '自定义', desc: '自由调整下方任意开关与参数滑条，实时生效。' }
    ];

    this.dom.modalBackdrop.classList.remove('sx-hidden');
    this.dom.modalBackdrop.innerHTML = `
      <div class="sx-modal" role="dialog" aria-modal="true" aria-label="玩法实验室">
        <div class="sx-modal-head">
          <div>
            <h2 class="sx-modal-title">⚙ 玩法实验室 · GAMEPLAY LAB</h2>
            <div class="sx-modal-sub">所有自定义规则自动保存至本地，暂停期间修改也可即时生效</div>
          </div>
          <button type="button" class="sx-btn sx-btn-ghost" id="sx-lab-close-x">✕</button>
        </div>

        <div class="sx-modal-body">
          <!-- 4 One-Tap Presets -->
          <div class="sx-section-label"><span>一键预设方案 · PRESETS</span></div>
          <div class="sx-preset-grid">
            ${presetCards.map((p) => `
              <button type="button" class="sx-preset-btn ${s.preset === p.id ? 'is-active' : ''}" data-preset="${p.id}">
                <strong>${p.label}</strong>
                <span>${p.desc}</span>
              </button>
            `).join('')}
          </div>

          <!-- Camera & Controls -->
          <div class="sx-lab-section">
            <div class="sx-section-label"><span>视角、操控与画质 · CAMERA & CONTROLS</span></div>
            <div class="sx-lab-grid-2" style="margin-bottom:10px;">
              <div>
                <div style="font-size:12px;color:var(--text-sub);margin-bottom:6px;">视角锁定模式</div>
                <div class="sx-select-inline">
                  ${[
                    { id: 'auto', label: '自动切镜' },
                    { id: 'cockpit', label: '驾驶舱' },
                    { id: 'chase', label: '纯追尾' },
                    { id: 'side', label: '纯2.5D' }
                  ].map((c) => `
                    <button type="button" class="sx-mini-pill ${s.cameraMode === c.id ? 'is-active' : ''}" data-lab-cam="${c.id}">${c.label}</button>
                  `).join('')}
                </div>
              </div>
              <div>
                <div style="font-size:12px;color:var(--text-sub);margin-bottom:6px;">3D 渲染画质档位</div>
                <div class="sx-select-inline">
                  ${QUALITY_OPTIONS.map((q) => `
                    <button type="button" class="sx-mini-pill ${s.quality === q.id ? 'is-active' : ''}" data-lab-quality="${q.id}">${q.label}</button>
                  `).join('')}
                </div>
              </div>
            </div>

            <div class="sx-lab-grid-2">
              <label class="sx-toggle-row">
                <div class="sx-toggle-info">
                  <strong>自动发射主炮</strong>
                  <small>PC / 手柄默认关闭（手动开火），手机默认开启</small>
                </div>
                <input type="checkbox" data-lab-toggle="autoFire" ${s.autoFire ? 'checked' : ''} />
                <span class="sx-switch"></span>
              </label>

              <label class="sx-toggle-row">
                <div class="sx-toggle-info">
                  <strong>追尾 / 驾驶舱 Y 轴反转</strong>
                  <small>模拟飞行摇杆式拉杆抬头、推杆俯冲</small>
                </div>
                <input type="checkbox" data-lab-toggle="invertChaseY" ${s.invertChaseY ? 'checked' : ''} />
                <span class="sx-switch"></span>
              </label>

              <label class="sx-toggle-row">
                <div class="sx-toggle-info">
                  <strong>驾驶舱桶滚防晕保护</strong>
                  <small>第一人称桶滚时保持地平线稳定不剧烈翻滚</small>
                </div>
                <input type="checkbox" data-lab-toggle="cockpitAntiNausea" ${s.cockpitAntiNausea ? 'checked' : ''} />
                <span class="sx-switch"></span>
              </label>

              <div class="sx-slider-row">
                <div class="sx-slider-head">
                  <span>手柄震动强度</span>
                  <span id="sx-val-rumbleStrength">${Math.round((s.rumbleStrength ?? 1) * 100)}%</span>
                </div>
                <input type="range" min="0" max="1" step="0.1" value="${s.rumbleStrength ?? 1}" data-lab-slider="rumbleStrength" data-fmt="pct" />
              </div>
            </div>
          </div>

          <!-- Gameplay Mechanism Toggles -->
          <div class="sx-lab-section">
            <div class="sx-section-label"><span>核心玩法机制开关 · MECHANISMS</span></div>
            <div class="sx-lab-grid-3">
              ${MECHANISM_TOGGLES.map((m) => `
                <label class="sx-toggle-row">
                  <div class="sx-toggle-info">
                    <strong>${m.label}</strong>
                    <small>${m.desc}</small>
                  </div>
                  <input type="checkbox" data-lab-toggle="${m.key}" ${s[m.key] ? 'checked' : ''} />
                  <span class="sx-switch"></span>
                </label>
              `).join('')}
            </div>
          </div>

          <!-- Combat Parameter Sliders -->
          <div class="sx-lab-section" style="margin-bottom:0;">
            <div class="sx-section-label"><span>战斗数值精调 · COMBAT PARAMETERS</span></div>
            <div class="sx-lab-grid-2">
              <div class="sx-slider-row">
                <div class="sx-slider-head">
                  <span>敌弹速度倍率</span>
                  <span id="sx-val-enemyBulletSpeed">${Number(s.enemyBulletSpeed).toFixed(2)}x</span>
                </div>
                <input type="range" min="0.5" max="1.8" step="0.05" value="${s.enemyBulletSpeed}" data-lab-slider="enemyBulletSpeed" data-fmt="mult" />
              </div>

              <div class="sx-slider-row">
                <div class="sx-slider-head">
                  <span>敌机密度倍率</span>
                  <span id="sx-val-enemyDensity">${Number(s.enemyDensity).toFixed(2)}x</span>
                </div>
                <input type="range" min="0.5" max="1.8" step="0.05" value="${s.enemyDensity}" data-lab-slider="enemyDensity" data-fmt="mult" />
              </div>

              <div class="sx-slider-row">
                <div class="sx-slider-head">
                  <span>己方火力倍率</span>
                  <span id="sx-val-playerDamageMult">${Number(s.playerDamageMult).toFixed(2)}x</span>
                </div>
                <input type="range" min="0.6" max="2.5" step="0.05" value="${s.playerDamageMult}" data-lab-slider="playerDamageMult" data-fmt="mult" />
              </div>

              <div class="sx-slider-row">
                <div class="sx-slider-head">
                  <span>初始生命数量</span>
                  <span id="sx-val-startLives">${s.startLives} 命</span>
                </div>
                <input type="range" min="1" max="10" step="1" value="${s.startLives}" data-lab-slider="startLives" data-fmt="lives" />
              </div>

              <div class="sx-slider-row">
                <div class="sx-slider-head">
                  <span>初始护盾层数</span>
                  <span id="sx-val-startShield">${s.startShield} 层</span>
                </div>
                <input type="range" min="0" max="6" step="1" value="${s.startShield}" data-lab-slider="startShield" data-fmt="shield" />
              </div>
            </div>
          </div>
        </div>

        <div class="sx-modal-foot">
          <button type="button" class="sx-btn sx-btn-ghost" id="sx-lab-reset">↺ 恢复默认设置</button>
          <div style="display:flex;gap:8px;">
            <button type="button" class="sx-btn sx-btn-primary" id="sx-lab-done" data-nav-item="1">✓ 应用并返回</button>
          </div>
        </div>
      </div>
    `;

    const mb = this.dom.modalBackdrop;
    mb.querySelector('#sx-lab-close-x')?.addEventListener('click', () => this.closeLabModal());
    mb.querySelector('#sx-lab-done')?.addEventListener('click', () => this.closeLabModal());
    mb.querySelector('#sx-lab-reset')?.addEventListener('click', () => {
      const defaults = createDefaultLabSettings(detectMobile());
      this.settings = { ...defaults, players: this.settings.players, p1Ship: this.settings.p1Ship };
      saveSettings(this.settings);
      this._syncMobileFireButton();
      this.engine?.applyLabSettings?.({ ...this.settings });
      if (this.view === 'lobby') this.renderLobby();
      this._renderLabModal();
    });

    mb.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => this._applyPreset(btn.dataset.preset));
    });

    mb.querySelectorAll('[data-lab-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._applyLabChange({ cameraMode: btn.dataset.labCam }, false);
        this._renderLabModal();
      });
    });

    mb.querySelectorAll('[data-lab-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._applyLabChange({ quality: btn.dataset.labQuality }, false);
        this._renderLabModal();
      });
    });

    mb.querySelectorAll('[data-lab-toggle]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.dataset.labToggle;
        const isControl = key === 'autoFire' || key === 'invertChaseY' || key === 'cockpitAntiNausea';
        this._applyLabChange({ [key]: input.checked }, !isControl);
        if (!isControl) {
          mb.querySelectorAll('[data-preset]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.preset === 'custom');
          });
        }
      });
    });

    mb.querySelectorAll('[data-lab-slider]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.labSlider;
        const val = Number(input.value);
        const fmt = input.dataset.fmt;
        const labelEl = mb.querySelector(`#sx-val-${key}`);
        if (labelEl) {
          if (fmt === 'pct') labelEl.textContent = `${Math.round(val * 100)}%`;
          else if (fmt === 'mult') labelEl.textContent = `${val.toFixed(2)}x`;
          else if (fmt === 'lives') labelEl.textContent = `${val} 命`;
          else if (fmt === 'shield') labelEl.textContent = `${val} 层`;
        }
        const isControl = key === 'rumbleStrength';
        this._applyLabChange({ [key]: val }, !isControl);
        if (!isControl) {
          mb.querySelectorAll('[data-preset]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.preset === 'custom');
          });
        }
      });
    });
  }

  closeLabModal() {
    if (this.labReturnModal === 'pause') {
      this.labReturnModal = null;
      this.openPauseModal();
      return;
    }
    if (this.labReturnModal === 'gameover' && this.gameOverReport) {
      this.labReturnModal = null;
      this.openGameOverModal(this.gameOverReport);
      return;
    }
    this.closeAllModals();
    if (this.view === 'game3d' && this.engine) {
      this.engine.setPaused?.(false);
    }
  }

  /* =========================================================================
   * 4. 3-CHOICE ROGUELITE BUFF & SYNERGY DRAFT MODAL
   * ========================================================================= */
  openBuffDraftModal(choices = [], activeBuffs = [], activeSynergies = [], sector = 1) {
    this.buffDraftState = { choices, activeBuffs, activeSynergies, sector };
    this.modal = 'buff';
    this.focusIdx = 0;

    const ownedSet = new Set(Array.isArray(activeBuffs) ? activeBuffs : []);

    this.dom.modalBackdrop.classList.remove('sx-hidden');
    this.dom.modalBackdrop.innerHTML = `
      <div class="sx-modal" role="dialog" aria-modal="true" aria-label="战术强化 3 选 1">
        <div class="sx-modal-head">
          <div>
            <h2 class="sx-modal-title">💠 SECTOR ${sector} 肃清 · 战术模块 3 选 1</h2>
            <div class="sx-modal-sub">点击卡片、按数字键 1 / 2 / 3 或使用手柄方向键 + A 确认</div>
          </div>
          <span class="sx-badge sx-badge-amber">ROGUELITE UPGRADE</span>
        </div>

        <div class="sx-modal-body">
          <div class="sx-buff-grid">
            ${choices.slice(0, 3).map((buff, idx) => {
              const unlockedSyn = SYNERGIES.find(
                (syn) =>
                  syn.requires.includes(buff.id) &&
                  syn.requires.every((req) => req === buff.id || ownedSet.has(req))
              );
              return `
                <button type="button" class="sx-card rarity-${buff.rarity || 'tactical'}" data-buff-idx="${idx}" data-nav-item="1">
                  <div class="sx-buff-top">
                    <span class="sx-buff-icon">${buff.icon || '⚡'}</span>
                    <span class="sx-badge ${buff.rarity === 'legend' ? 'sx-badge-amber' : buff.rarity === 'elite' ? 'sx-badge-emerald' : ''}">${escapeHtml(buff.tag || '战术')}</span>
                  </div>
                  <div class="sx-buff-name">${escapeHtml(buff.name)}</div>
                  <div class="sx-buff-desc">${escapeHtml(buff.desc)}</div>
                  ${unlockedSyn ? `<div class="sx-buff-synergy-hint">★ 激活组合技：${unlockedSyn.icon} ${escapeHtml(unlockedSyn.name)}</div>` : ''}
                  <div class="sx-buff-keyhint">按键 [${idx + 1}] 或 点击装备</div>
                </button>
              `;
            }).join('')}
          </div>

          ${activeSynergies && activeSynergies.length ? `
            <div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--line-dim);">
              <div class="sx-section-label" style="margin-bottom:6px;"><span>已激活组合技 · ACTIVE SYNERGIES</span></div>
              <div class="sx-synergy-strip">
                ${activeSynergies.map((id) => {
                  const syn = SYNERGIES.find((item) => item.id === id);
                  return syn ? `<span class="sx-synergy-chip">${syn.icon} ${escapeHtml(syn.name)}</span>` : '';
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    this.dom.modalBackdrop.querySelectorAll('[data-buff-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._selectBuffByIndex(Number(btn.dataset.buffIdx));
      });
    });
    this._applyModalFocus();
  }

  _selectBuffByIndex(idx) {
    if (!this.buffDraftState || !this.buffDraftState.choices[idx]) return;
    const chosen = this.buffDraftState.choices[idx];
    this.buffDraftState = null;
    this.closeAllModals();
    audio.sfxPowerup?.();
    this.engine?.pickBuff?.(chosen.id);
  }

  /* =========================================================================
   * 5. PAUSE & CONTROLS GUIDE MODAL
   * ========================================================================= */
  openPauseModal() {
    this.modal = 'pause';
    this.focusIdx = 0;

    this.dom.modalBackdrop.classList.remove('sx-hidden');
    this.dom.modalBackdrop.innerHTML = `
      <div class="sx-modal sx-modal-sm" role="dialog" aria-modal="true" aria-label="作战暂停">
        <div class="sx-modal-head">
          <div>
            <h2 class="sx-modal-title">⏸ 战术暂停 · PAUSED</h2>
            <div class="sx-modal-sub">随时打开玩法实验室进行实时规则调参</div>
          </div>
          <span class="sx-badge">3D ENGINE</span>
        </div>

        <div class="sx-modal-body">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:14px;">
            <button type="button" class="sx-btn sx-btn-primary" id="sx-pause-resume" data-nav-item="1">▶ 继续战斗</button>
            <button type="button" class="sx-btn sx-btn-amber" id="sx-pause-lab" data-nav-item="1">⚙ 玩法实验室</button>
            <button type="button" class="sx-btn sx-btn-ghost" id="sx-pause-bgm" data-nav-item="1">${this.audioBgm ? '🎵 BGM：开' : '🔇 BGM：关'}</button>
            <button type="button" class="sx-btn sx-btn-ghost" id="sx-pause-sfx" data-nav-item="1">${this.audioSfx ? '🔊 SFX：开' : '🔇 SFX：关'}</button>
            <button type="button" class="sx-btn sx-btn-ghost" id="sx-pause-fs" data-nav-item="1">⛶ 切换全屏</button>
            <button type="button" class="sx-btn sx-btn-danger" id="sx-pause-lobby" data-nav-item="1">↩ 返回主大厅</button>
          </div>

          <div class="sx-section-label"><span>键鼠 / 手柄操作速查 · CONTROLS</span></div>
          <div class="sx-controls-table">
            <div class="sx-ctrl-item"><span>移动战机</span><kbd class="sx-kbd">WASD / 左摇杆</kbd></div>
            <div class="sx-ctrl-item"><span>手动开火</span><kbd class="sx-kbd">左键 / J / RT</kbd></div>
            <div class="sx-ctrl-item"><span>按住多目标锁敌</span><kbd class="sx-kbd">右键 / K / LT</kbd></div>
            <div class="sx-ctrl-item"><span>切换 5 种武器</span><kbd class="sx-kbd">1-5 / Q / E / Y</kbd></div>
            <div class="sx-ctrl-item"><span>桶滚闪避弹反</span><kbd class="sx-kbd">Shift / L / A</kbd></div>
            <div class="sx-ctrl-item"><span>热诱弹解除锁定</span><kbd class="sx-kbd">F / X</kbd></div>
            <div class="sx-ctrl-item"><span>黑白子弹时间</span><kbd class="sx-kbd">Space / RB / B</kbd></div>
            <div class="sx-ctrl-item"><span>第一人称驾驶舱</span><kbd class="sx-kbd">C / 右摇杆按下</kbd></div>
          </div>
        </div>
      </div>
    `;

    const mb = this.dom.modalBackdrop;
    mb.querySelector('#sx-pause-resume')?.addEventListener('click', () => this.resumeFromPause());
    mb.querySelector('#sx-pause-lab')?.addEventListener('click', () => this.openLabModal('pause'));
    mb.querySelector('#sx-pause-bgm')?.addEventListener('click', () => {
      this.audioBgm = !this.audioBgm;
      audio.setBgm(this.audioBgm);
      this.openPauseModal();
    });
    mb.querySelector('#sx-pause-sfx')?.addEventListener('click', () => {
      this.audioSfx = !this.audioSfx;
      audio.setSfx(this.audioSfx);
      this.openPauseModal();
    });
    mb.querySelector('#sx-pause-fs')?.addEventListener('click', () => this.toggleFullscreen());
    mb.querySelector('#sx-pause-lobby')?.addEventListener('click', () => this.showLobby());
    this._applyModalFocus();
  }

  resumeFromPause() {
    this.closeAllModals();
    this.engine?.setPaused?.(false);
  }

  /* =========================================================================
   * 6. MISSION REPORT GAME OVER MODAL
   * ========================================================================= */
  openGameOverModal(report = {}) {
    this.gameOverReport = report;
    const score = Number(report.score) || 0;
    const isNewBest = score >= this.bestScore && score > 0;
    if (score > this.bestScore) {
      this.bestScore = Math.floor(score);
      saveBestScore(this.bestScore);
    }

    this.modal = 'gameover';
    this.focusIdx = 0;

    this.dom.modalBackdrop.classList.remove('sx-hidden');
    this.dom.modalBackdrop.innerHTML = `
      <div class="sx-modal sx-modal-sm" role="dialog" aria-modal="true" aria-label="作战报告">
        <div class="sx-modal-head">
          <div>
            <h2 class="sx-modal-title">${report.victory ? '🏆 战役胜利 · MISSION ACCOMPLISHED' : '💥 机体失联 · MISSION REPORT'}</h2>
            <div class="sx-modal-sub">${report.konami ? '★ 30命秘籍已启用' : 'SALAMANDER XXI 立体深空拦截战报'}</div>
          </div>
          ${isNewBest ? '<span class="sx-badge sx-badge-amber">NEW RECORD!</span>' : '<span class="sx-badge sx-badge-crimson">DEBRIEF</span>'}
        </div>

        <div class="sx-modal-body">
          <div class="sx-report-stats">
            <div class="sx-stat-card">
              <label>FINAL SCORE</label>
              <strong>${formatScore(score)}</strong>
            </div>
            <div class="sx-stat-card">
              <label>HIGH SCORE</label>
              <strong style="color:var(--amber);">${formatScore(Math.max(this.bestScore, Number(report.bestScore) || 0))}</strong>
            </div>
            <div class="sx-stat-card">
              <label>SECTOR REACHED</label>
              <strong>S-${report.sector || 1}</strong>
            </div>
            <div class="sx-stat-card">
              <label>ENEMIES DOWN</label>
              <strong>${formatScore(report.kills || 0)}</strong>
            </div>
            <div class="sx-stat-card">
              <label>BOSS PARTS BROKEN</label>
              <strong>${formatScore(report.bossPartsBroken || 0)}</strong>
            </div>
            <div class="sx-stat-card">
              <label>MAX COMBO / GRAZE</label>
              <strong>x${Math.max(1, report.maxCombo || 1)} / ${report.graze || 0}</strong>
            </div>
          </div>
        </div>

        <div class="sx-modal-foot">
          <button type="button" class="sx-btn sx-btn-ghost" id="sx-go-lobby" data-nav-item="1">↩ 返回大厅</button>
          <div style="display:flex;gap:8px;">
            <button type="button" class="sx-btn sx-btn-amber" id="sx-go-lab" data-nav-item="1">⚙ 玩法实验室</button>
            <button type="button" class="sx-btn sx-btn-primary" id="sx-go-retry" data-nav-item="1">🚀 再次出击</button>
          </div>
        </div>
      </div>
    `;

    const mb = this.dom.modalBackdrop;
    mb.querySelector('#sx-go-retry')?.addEventListener('click', () => this.launch3DGame());
    mb.querySelector('#sx-go-lab')?.addEventListener('click', () => this.openLabModal('gameover'));
    mb.querySelector('#sx-go-lobby')?.addEventListener('click', () => this.showLobby());
    this._applyModalFocus();
  }

  closeAllModals() {
    this.modal = null;
    this.dom.modalBackdrop.classList.add('sx-hidden');
    this.dom.modalBackdrop.innerHTML = '';
  }
}

// Bootstrap Application
const mountEl = document.getElementById('app');
if (mountEl) {
  window.__salamanderApp = new SalamanderApp(mountEl);
}
