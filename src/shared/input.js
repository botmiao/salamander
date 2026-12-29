// Unified 1P & 2P Input Manager — Keyboard, Mouse, Relative Mobile Touch & HTML5 Gamepad API
// CRITICAL DEFAULT: Manual fire only unless settings.autoFire is explicitly true.

const KONAMI_SEQUENCE = [
  'ArrowUp', 'ArrowUp',
  'ArrowDown', 'ArrowDown',
  'ArrowLeft', 'ArrowRight',
  'ArrowLeft', 'ArrowRight',
  'KeyB', 'KeyA',
];

const PREVENT_SCROLL_KEYS = new Set([
  'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

const VIRTUAL_ACTION_ALIASES = {
  fire: 'fire',
  lock: 'lockHold',
  lockHold: 'lockHold',
  lockon: 'lockHold',
  missile: 'lockHold',
  barrelRoll: 'barrelRoll',
  roll: 'barrelRoll',
  barrel: 'barrelRoll',
  flare: 'flare',
  chaff: 'flare',
  overdrive: 'overdrive',
  bulletTime: 'overdrive',
  slowmo: 'overdrive',
  nextWeapon: 'nextWeapon',
  weaponNext: 'nextWeapon',
  weapon: 'nextWeapon',
  prevWeapon: 'prevWeapon',
  weaponPrev: 'prevWeapon',
  toggleCockpit: 'toggleCockpit',
  cockpit: 'toggleCockpit',
  focus: 'focus',
  pause: 'pause',
  confirm: 'confirm',
  weapon0: 'weapon0',
  weapon1: 'weapon1',
  weapon2: 'weapon2',
  weapon3: 'weapon3',
  weapon4: 'weapon4',
};

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function readButton(gp, idx, threshold = 0.25) {
  if (!gp || !gp.buttons || idx >= gp.buttons.length) return false;
  const b = gp.buttons[idx];
  if (!b) return false;
  return Boolean(b.pressed || (typeof b.value === 'number' && b.value > threshold));
}

function applyRadialDeadzone(x, y, deadzone = 0.18) {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const inv = scaled / mag;
  return { x: x * inv, y: y * inv };
}

function createEmptyGamepadState() {
  return {
    connected: false,
    moveX: 0,
    moveY: 0,
    fire: false,
    lockHold: false,
    barrelRoll: false,
    overdrive: false,
    flare: false,
    nextWeapon: false,
    focus: false,
    toggleCockpit: false,
    pause: false,
    confirm: false,
    dpadLeft: false,
    dpadRight: false,
    dpadUp: false,
    dpadDown: false,
    btnA: false,
    btnB: false,
    stickNavX: 0,
  };
}

export class InputManager {
  constructor(canvasEl = null) {
    this.canvas = canvasEl || null;
    this._destroyed = false;

    // Keyboard state
    this._keysHeld = new Set();
    this._pendingKeyPresses = new Set();
    this._pendingKeyReleases = new Set();
    this._frameKeyPresses = new Set();
    this._frameKeyReleases = new Set();

    // Mouse state
    this._mouseButtons = new Set();
    this._pendingMouseReleases = new Set();
    this._frameMouseReleases = new Set();
    this._pendingWheelDir = 0;
    this._frameWheelDir = 0;
    this._lastWheelMs = 0;

    // Relative touch drag state (thumb never covers ship)
    this._activeTouchId = null;
    this._touchLastX = 0;
    this._touchLastY = 0;
    this._touchDeltaX = 0;
    this._touchDeltaY = 0;
    this._touchVelX = 0;
    this._touchVelY = 0;
    this._lastTouchMoveMs = 0;
    this._touchMoveX = 0;
    this._touchMoveY = 0;

    // On-screen mobile virtual actions (player 0)
    this._virtualHeld = new Set();
    this._pendingVirtualPresses = new Set();
    this._pendingVirtualReleases = new Set();
    this._frameVirtualPresses = new Set();
    this._frameVirtualReleases = new Set();

    // Gamepad tracking (supports multiple controllers for 1P & 2P)
    this._connectedGamepads = [];
    this._prevGp = [createEmptyGamepadState(), createEmptyGamepadState()];
    this._currGp = [createEmptyGamepadState(), createEmptyGamepadState()];
    this._gpEdges = [
      this._createEmptyGpEdges(),
      this._createEmptyGpEdges(),
    ];

    // Lock-on edge tracking per player
    this._prevLockHold = [false, false];
    this._currLockHold = [false, false];
    this._lockReleased = [false, false];

    // Konami code rolling history
    this._konamiHistory = [];
    this._konamiTriggered = false;

    // Bound event handlers for clean removal in destroy()
    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onKeyUp = this._handleKeyUp.bind(this);
    this._onMouseDown = this._handleMouseDown.bind(this);
    this._onMouseUp = this._handleMouseUp.bind(this);
    this._onContextMenu = this._handleContextMenu.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onTouchStart = this._handleTouchStart.bind(this);
    this._onTouchMove = this._handleTouchMove.bind(this);
    this._onTouchEnd = this._handleTouchEnd.bind(this);
    this._onBlur = this._handleBlur.bind(this);
    this._onGamepadConnected = this._handleGamepadChange.bind(this);
    this._onGamepadDisconnected = this._handleGamepadChange.bind(this);

    this._attachListeners();
    this._refreshGamepads();
  }

  _createEmptyGpEdges() {
    return {
      barrelRoll: false,
      overdrive: false,
      flare: false,
      nextWeapon: false,
      toggleCockpit: false,
      pause: false,
      confirm: false,
      navX: 0,
    };
  }

  _attachListeners() {
    if (typeof window === 'undefined') return;

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('gamepadconnected', this._onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this._onGamepadDisconnected);

    if (this.canvas) {
      this.canvas.addEventListener('mousedown', this._onMouseDown);
      this.canvas.addEventListener('contextmenu', this._onContextMenu);
      this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
      this.canvas.addEventListener('touchstart', this._onTouchStart, { passive: false });
      this.canvas.addEventListener('touchmove', this._onTouchMove, { passive: false });
      this.canvas.addEventListener('touchend', this._onTouchEnd, { passive: false });
      this.canvas.addEventListener('touchcancel', this._onTouchEnd, { passive: false });
    }
  }

  _isTextInputTarget(target) {
    if (!target || !target.tagName) return false;
    const tag = target.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  _pushKonamiToken(token) {
    this._konamiHistory.push(token);
    if (this._konamiHistory.length > KONAMI_SEQUENCE.length) {
      this._konamiHistory.shift();
    }
    if (this._konamiHistory.length === KONAMI_SEQUENCE.length) {
      let match = true;
      for (let i = 0; i < KONAMI_SEQUENCE.length; i++) {
        if (this._konamiHistory[i] !== KONAMI_SEQUENCE[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        this._konamiTriggered = true;
        this._konamiHistory.length = 0;
      }
    }
  }

  _handleKeyDown(e) {
    if (this._isTextInputTarget(e.target)) return;
    const code = e.code;
    if (PREVENT_SCROLL_KEYS.has(code)) {
      e.preventDefault();
    }
    if (!e.repeat && !this._keysHeld.has(code)) {
      this._pendingKeyPresses.add(code);
      this._pushKonamiToken(code);
    }
    this._keysHeld.add(code);
  }

  _handleKeyUp(e) {
    const code = e.code;
    if (this._keysHeld.has(code)) {
      this._keysHeld.delete(code);
      this._pendingKeyReleases.add(code);
    }
  }

  _handleMouseDown(e) {
    if (e.button === 0 || e.button === 2) {
      this._mouseButtons.add(e.button);
    }
  }

  _handleMouseUp(e) {
    if (this._mouseButtons.has(e.button)) {
      this._mouseButtons.delete(e.button);
      this._pendingMouseReleases.add(e.button);
    }
  }

  _handleContextMenu(e) {
    e.preventDefault();
  }

  _handleWheel(e) {
    e.preventDefault();
    const now = nowMs();
    if (now - this._lastWheelMs < 85) return;
    if (Math.abs(e.deltaY) < 4) return;
    this._lastWheelMs = now;
    this._pendingWheelDir = e.deltaY > 0 ? 1 : -1;
  }

  _handleTouchStart(e) {
    e.preventDefault();
    if (this._activeTouchId !== null) return;
    const t = e.changedTouches && e.changedTouches[0];
    if (!t) return;
    this._activeTouchId = t.identifier;
    this._touchLastX = t.clientX;
    this._touchLastY = t.clientY;
    this._touchDeltaX = 0;
    this._touchDeltaY = 0;
    this._touchVelX = 0;
    this._touchVelY = 0;
    this._lastTouchMoveMs = nowMs();
  }

  _handleTouchMove(e) {
    e.preventDefault();
    if (this._activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this._activeTouchId) {
        const dx = t.clientX - this._touchLastX;
        const dy = t.clientY - this._touchLastY;
        this._touchLastX = t.clientX;
        this._touchLastY = t.clientY;
        this._touchDeltaX += dx;
        this._touchDeltaY += dy;
        this._lastTouchMoveMs = nowMs();
        break;
      }
    }
  }

  _handleTouchEnd(e) {
    e.preventDefault();
    if (this._activeTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this._activeTouchId) {
        this._activeTouchId = null;
        this._touchDeltaX = 0;
        this._touchDeltaY = 0;
        this._touchVelX = 0;
        this._touchVelY = 0;
        break;
      }
    }
  }

  _handleBlur() {
    this._keysHeld.clear();
    this._mouseButtons.clear();
    this._virtualHeld.clear();
    this._activeTouchId = null;
    this._touchDeltaX = 0;
    this._touchDeltaY = 0;
    this._touchVelX = 0;
    this._touchVelY = 0;
  }

  _handleGamepadChange() {
    this._refreshGamepads();
  }

  _refreshGamepads() {
    this._connectedGamepads = [];
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }
    try {
      const raw = navigator.getGamepads();
      if (!raw) return;
      for (let i = 0; i < raw.length; i++) {
        const gp = raw[i];
        if (gp && gp.connected) {
          this._connectedGamepads.push(gp);
        }
      }
    } catch (_) {
      // Ignore permission/sandbox errors when polling gamepads
    }
  }

  /**
   * Trigger an on-screen mobile virtual button action (applies to Player 1).
   * @param {string} name - Action name (e.g. 'fire', 'lockHold'/'lock', 'barrelRoll', 'flare', 'overdrive', 'nextWeapon', 'prevWeapon', 'toggleCockpit', 'focus', 'pause', 'confirm', 'weapon0'..'weapon4')
   * @param {boolean} pressed - True on touchstart/pointerdown, false on touchend/pointerup
   */
  triggerVirtualAction(name, pressed) {
    const key = VIRTUAL_ACTION_ALIASES[name] || name;
    if (!key) return;
    if (pressed) {
      if (!this._virtualHeld.has(key)) {
        this._pendingVirtualPresses.add(key);
      }
      this._virtualHeld.add(key);
    } else {
      if (this._virtualHeld.has(key)) {
        this._virtualHeld.delete(key);
        this._pendingVirtualReleases.add(key);
      }
    }
  }

  _pollSingleGamepad(gp, prev) {
    const st = createEmptyGamepadState();
    if (!gp || !gp.connected) return st;

    st.connected = true;

    // Left stick with radial deadzone + D-pad override
    const rawX = gp.axes && gp.axes.length > 0 ? gp.axes[0] : 0;
    const rawY = gp.axes && gp.axes.length > 1 ? gp.axes[1] : 0;
    const stick = applyRadialDeadzone(rawX, rawY, 0.18);

    st.dpadUp = readButton(gp, 12, 0.5);
    st.dpadDown = readButton(gp, 13, 0.5);
    st.dpadLeft = readButton(gp, 14, 0.5);
    st.dpadRight = readButton(gp, 15, 0.5);

    const dpadX = (st.dpadRight ? 1 : 0) - (st.dpadLeft ? 1 : 0);
    const dpadY = (st.dpadDown ? 1 : 0) - (st.dpadUp ? 1 : 0);

    st.moveX = dpadX !== 0 ? dpadX : stick.x;
    st.moveY = dpadY !== 0 ? dpadY : stick.y;

    // Standard Xbox / PlayStation / Switch button mapping:
    // RT btn[7] = Fire; LT btn[6] = Hold Lock-On;
    // A btn[0] = Barrel Roll / Confirm; B btn[1] or RB btn[5] = Overdrive;
    // X btn[2] = Chaff & Flare; Y btn[3] = Cycle Next Weapon;
    // LB btn[4] = Precision Focus; RS click btn[11] = Toggle Cockpit; Start btn[9] = Pause
    st.btnA = readButton(gp, 0, 0.5);
    st.btnB = readButton(gp, 1, 0.5);

    st.fire = readButton(gp, 7, 0.25);
    st.lockHold = readButton(gp, 6, 0.25);
    st.barrelRoll = st.btnA;
    st.confirm = st.btnA;
    st.overdrive = st.btnB || readButton(gp, 5, 0.5);
    st.flare = readButton(gp, 2, 0.5);
    st.nextWeapon = readButton(gp, 3, 0.5);
    st.focus = readButton(gp, 4, 0.5);
    st.toggleCockpit = readButton(gp, 11, 0.5);
    st.pause = readButton(gp, 9, 0.5);

    // Discrete horizontal stick threshold for menu navigation
    if (stick.x > 0.55) st.stickNavX = 1;
    else if (stick.x < -0.55) st.stickNavX = -1;
    else st.stickNavX = 0;

    // Feed Gamepad D-pad & B/A rising edges into Konami tracker (player 0 convenience)
    if (prev) {
      if (st.dpadUp && !prev.dpadUp) this._pushKonamiToken('ArrowUp');
      if (st.dpadDown && !prev.dpadDown) this._pushKonamiToken('ArrowDown');
      if (st.dpadLeft && !prev.dpadLeft) this._pushKonamiToken('ArrowLeft');
      if (st.dpadRight && !prev.dpadRight) this._pushKonamiToken('ArrowRight');
      if (st.btnB && !prev.btnB) this._pushKonamiToken('KeyB');
      if (st.btnA && !prev.btnA) this._pushKonamiToken('KeyA');
    }

    return st;
  }

  poll(dt = 1 / 60) {
    if (this._destroyed) return;

    const safeDt = clamp(dt > 0 ? dt : 1 / 60, 0.004, 0.1);

    // 1. Drain one-shot event queues into this frame's snapshot
    this._frameKeyPresses = new Set(this._pendingKeyPresses);
    this._pendingKeyPresses.clear();

    this._frameKeyReleases = new Set(this._pendingKeyReleases);
    this._pendingKeyReleases.clear();

    this._frameMouseReleases = new Set(this._pendingMouseReleases);
    this._pendingMouseReleases.clear();

    this._frameWheelDir = this._pendingWheelDir;
    this._pendingWheelDir = 0;

    this._frameVirtualPresses = new Set(this._pendingVirtualPresses);
    this._pendingVirtualPresses.clear();

    this._frameVirtualReleases = new Set(this._pendingVirtualReleases);
    this._pendingVirtualReleases.clear();

    // 2. Convert relative touch drag deltas into crisp normalized velocity [-1, 1]
    const now = nowMs();
    if (this._activeTouchId !== null) {
      if (this._touchDeltaX !== 0 || this._touchDeltaY !== 0) {
        const instVx = this._touchDeltaX / safeDt;
        const instVy = this._touchDeltaY / safeDt;
        this._touchVelX = this._touchVelX * 0.25 + instVx * 0.75;
        this._touchVelY = this._touchVelY * 0.25 + instVy * 0.75;
        this._touchDeltaX = 0;
        this._touchDeltaY = 0;
      } else if (now - this._lastTouchMoveMs < 28) {
        // Bridge 60Hz touch sampling on 120Hz displays without drift
        this._touchVelX *= 0.55;
        this._touchVelY *= 0.55;
      } else {
        // Finger resting still -> ship stops immediately
        this._touchVelX = 0;
        this._touchVelY = 0;
      }
      // ~340 px/s thumb drag reaches full ship speed
      this._touchMoveX = clamp(this._touchVelX / 340, -1, 1);
      this._touchMoveY = clamp(this._touchVelY / 340, -1, 1);
    } else {
      this._touchVelX = 0;
      this._touchVelY = 0;
      this._touchMoveX = 0;
      this._touchMoveY = 0;
    }

    // 3. Poll HTML5 Gamepads for P1 & P2 and compute edge triggers
    this._refreshGamepads();
    for (let p = 0; p < 2; p++) {
      const prev = this._currGp[p];
      this._prevGp[p] = prev;
      const gp = this._connectedGamepads[p] || null;
      const curr = this._pollSingleGamepad(gp, p === 0 ? prev : null);
      this._currGp[p] = curr;

      const edges = this._createEmptyGpEdges();
      edges.barrelRoll = curr.barrelRoll && !prev.barrelRoll;
      edges.overdrive = curr.overdrive && !prev.overdrive;
      edges.flare = curr.flare && !prev.flare;
      edges.nextWeapon = curr.nextWeapon && !prev.nextWeapon;
      edges.toggleCockpit = curr.toggleCockpit && !prev.toggleCockpit;
      edges.pause = curr.pause && !prev.pause;
      edges.confirm = curr.confirm && !prev.confirm;

      let navX = 0;
      if ((curr.dpadLeft && !prev.dpadLeft) || (curr.stickNavX === -1 && prev.stickNavX !== -1)) {
        navX = -1;
      } else if ((curr.dpadRight && !prev.dpadRight) || (curr.stickNavX === 1 && prev.stickNavX !== 1)) {
        navX = 1;
      }
      edges.navX = navX;
      this._gpEdges[p] = edges;
    }

    // 4. Compute per-player Lock-On Hold & Lock-On Release edge triggers
    const p1LockNow =
      this._mouseButtons.has(2) ||
      this._keysHeld.has('KeyK') ||
      this._keysHeld.has('KeyX') ||
      this._virtualHeld.has('lockHold') ||
      this._currGp[0].lockHold;

    const p1QuickRelease =
      this._frameMouseReleases.has(2) ||
      this._frameKeyReleases.has('KeyK') ||
      this._frameKeyReleases.has('KeyX') ||
      this._frameVirtualReleases.has('lockHold');

    this._lockReleased[0] = (this._prevLockHold[0] && !p1LockNow) || (!p1LockNow && p1QuickRelease);
    this._currLockHold[0] = p1LockNow;
    this._prevLockHold[0] = p1LockNow;

    const p2LockNow =
      this._keysHeld.has('Period') ||
      this._currGp[1].lockHold;

    const p2QuickRelease = this._frameKeyReleases.has('Period');

    this._lockReleased[1] = (this._prevLockHold[1] && !p2LockNow) || (!p2LockNow && p2QuickRelease);
    this._currLockHold[1] = p2LockNow;
    this._prevLockHold[1] = p2LockNow;
  }

  getPlayerInput(playerIdx = 0, settings = {}) {
    const p = playerIdx === 1 ? 1 : 0;
    const isTwoPlayer = Boolean(settings && settings.players === 2);
    const autoFire = Boolean(settings && settings.autoFire);
    const gp = this._currGp[p];
    const gpEdge = this._gpEdges[p];

    if (p === 0) {
      // --- PLAYER 1 (Keyboard WASD + 1P Arrows, Mouse, Mobile Touch, Gamepad 0) ---
      const useArrowsForP1 = !isTwoPlayer;
      const left = this._keysHeld.has('KeyA') || (useArrowsForP1 && this._keysHeld.has('ArrowLeft'));
      const right = this._keysHeld.has('KeyD') || (useArrowsForP1 && this._keysHeld.has('ArrowRight'));
      const up = this._keysHeld.has('KeyW') || (useArrowsForP1 && this._keysHeld.has('ArrowUp'));
      const down = this._keysHeld.has('KeyS') || (useArrowsForP1 && this._keysHeld.has('ArrowDown'));

      let moveX = (right ? 1 : 0) - (left ? 1 : 0);
      let moveY = (down ? 1 : 0) - (up ? 1 : 0);

      // Combine keyboard, gamepad, and relative touch input cleanly
      if (moveX === 0 && moveY === 0) {
        if (Math.abs(gp.moveX) > 0.01 || Math.abs(gp.moveY) > 0.01) {
          moveX = gp.moveX;
          moveY = gp.moveY;
        } else if (this._touchMoveX !== 0 || this._touchMoveY !== 0) {
          moveX = this._touchMoveX;
          moveY = this._touchMoveY;
        }
      }

      // Normalize diagonal magnitude so diagonal keyboard flight is uniform
      const mag = Math.hypot(moveX, moveY);
      if (mag > 1) {
        moveX /= mag;
        moveY /= mag;
      }

      // CRITICAL MANUAL FIRE DEFAULT: only fires when actively pressed unless settings.autoFire is true
      const manualFire =
        this._mouseButtons.has(0) ||
        this._keysHeld.has('KeyJ') ||
        this._keysHeld.has('KeyZ') ||
        this._virtualHeld.has('fire') ||
        gp.fire;

      const fire = manualFire || autoFire;

      const lockHold = this._currLockHold[0];
      const lockReleased = this._lockReleased[0];

      const barrelRoll =
        this._frameKeyPresses.has('ShiftLeft') ||
        this._frameKeyPresses.has('KeyL') ||
        this._frameVirtualPresses.has('barrelRoll') ||
        gpEdge.barrelRoll;

      const flare =
        this._frameKeyPresses.has('KeyF') ||
        this._frameVirtualPresses.has('flare') ||
        gpEdge.flare;

      const overdrive =
        this._frameKeyPresses.has('Space') ||
        this._frameVirtualPresses.has('overdrive') ||
        gpEdge.overdrive;

      const nextWeapon =
        this._frameKeyPresses.has('KeyE') ||
        this._frameWheelDir > 0 ||
        this._frameVirtualPresses.has('nextWeapon') ||
        gpEdge.nextWeapon;

      const prevWeapon =
        this._frameKeyPresses.has('KeyQ') ||
        this._frameWheelDir < 0 ||
        this._frameVirtualPresses.has('prevWeapon');

      let weaponSlot = -1;
      for (let slot = 0; slot < 5; slot++) {
        if (
          this._frameKeyPresses.has(`Digit${slot + 1}`) ||
          this._frameVirtualPresses.has(`weapon${slot}`)
        ) {
          weaponSlot = slot;
          break;
        }
      }

      const toggleCockpit =
        this._frameKeyPresses.has('KeyC') ||
        this._frameVirtualPresses.has('toggleCockpit') ||
        gpEdge.toggleCockpit;

      const focus =
        this._keysHeld.has('ControlLeft') ||
        this._keysHeld.has('AltLeft') ||
        this._virtualHeld.has('focus') ||
        gp.focus;

      const pause =
        this._frameKeyPresses.has('KeyP') ||
        this._frameKeyPresses.has('Escape') ||
        this._frameVirtualPresses.has('pause') ||
        gpEdge.pause;

      const confirm =
        this._frameKeyPresses.has('Enter') ||
        this._frameKeyPresses.has('Space') ||
        this._frameKeyPresses.has('KeyJ') ||
        this._frameKeyPresses.has('KeyZ') ||
        this._frameVirtualPresses.has('confirm') ||
        gpEdge.confirm;

      let navX = 0;
      if (
        this._frameKeyPresses.has('KeyA') ||
        (useArrowsForP1 && this._frameKeyPresses.has('ArrowLeft')) ||
        gpEdge.navX === -1
      ) {
        navX = -1;
      } else if (
        this._frameKeyPresses.has('KeyD') ||
        (useArrowsForP1 && this._frameKeyPresses.has('ArrowRight')) ||
        gpEdge.navX === 1
      ) {
        navX = 1;
      }

      return {
        moveX,
        moveY,
        fire,
        lockHold,
        lockReleased,
        barrelRoll,
        flare,
        overdrive,
        nextWeapon,
        prevWeapon,
        weaponSlot,
        toggleCockpit,
        focus,
        pause,
        confirm,
        navX,
      };
    }

    // --- PLAYER 2 (Keyboard Arrows + Numpad/Punctuation, Gamepad 1) ---
    const left = this._keysHeld.has('ArrowLeft');
    const right = this._keysHeld.has('ArrowRight');
    const up = this._keysHeld.has('ArrowUp');
    const down = this._keysHeld.has('ArrowDown');

    let moveX = (right ? 1 : 0) - (left ? 1 : 0);
    let moveY = (down ? 1 : 0) - (up ? 1 : 0);

    if (moveX === 0 && moveY === 0 && (Math.abs(gp.moveX) > 0.01 || Math.abs(gp.moveY) > 0.01)) {
      moveX = gp.moveX;
      moveY = gp.moveY;
    }

    const mag = Math.hypot(moveX, moveY);
    if (mag > 1) {
      moveX /= mag;
      moveY /= mag;
    }

    const manualFire =
      this._keysHeld.has('Numpad0') ||
      this._keysHeld.has('Comma') ||
      gp.fire;

    const fire = manualFire || autoFire;

    const lockHold = this._currLockHold[1];
    const lockReleased = this._lockReleased[1];

    const barrelRoll =
      this._frameKeyPresses.has('Slash') ||
      gpEdge.barrelRoll;

    const flare =
      this._frameKeyPresses.has('Semicolon') ||
      gpEdge.flare;

    const overdrive =
      this._frameKeyPresses.has('Numpad2') ||
      gpEdge.overdrive;

    const nextWeapon =
      this._frameKeyPresses.has('Numpad3') ||
      gpEdge.nextWeapon;

    const prevWeapon = this._frameKeyPresses.has('Numpad1');
    const weaponSlot = -1;
    const toggleCockpit = gpEdge.toggleCockpit;
    const focus = this._keysHeld.has('ShiftRight') || gp.focus;
    const pause = gpEdge.pause;

    const confirm =
      this._frameKeyPresses.has('Numpad0') ||
      this._frameKeyPresses.has('Comma') ||
      this._frameKeyPresses.has('NumpadEnter') ||
      gpEdge.confirm;

    let navX = 0;
    if (this._frameKeyPresses.has('ArrowLeft') || gpEdge.navX === -1) {
      navX = -1;
    } else if (this._frameKeyPresses.has('ArrowRight') || gpEdge.navX === 1) {
      navX = 1;
    }

    return {
      moveX,
      moveY,
      fire,
      lockHold,
      lockReleased,
      barrelRoll,
      flare,
      overdrive,
      nextWeapon,
      prevWeapon,
      weaponSlot,
      toggleCockpit,
      focus,
      pause,
      confirm,
      navX,
    };
  }

  rumble(playerIdx = 0, strong = 0.5, weak = 0.5, durationMs = 120, strengthMult = 1.0) {
    if (this._destroyed) return;
    const mult = Number.isFinite(strengthMult) ? Math.max(0, strengthMult) : 1.0;
    const strongMag = clamp(strong * mult, 0, 1);
    const weakMag = clamp(weak * mult, 0, 1);
    const dur = Math.max(0, Math.round(durationMs));
    if (dur <= 0 || (strongMag <= 0 && weakMag <= 0)) return;

    const p = playerIdx === 1 ? 1 : 0;
    const gp = this._connectedGamepads[p];
    if (!gp) return;

    try {
      const actuator = gp.vibrationActuator;
      if (actuator && typeof actuator.playEffect === 'function') {
        const res = actuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: dur,
          strongMagnitude: strongMag,
          weakMagnitude: weakMag,
        });
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
        return;
      }

      // Legacy hapticActuators fallback
      if (gp.hapticActuators && gp.hapticActuators.length > 0) {
        const h = gp.hapticActuators[0];
        if (h && typeof h.pulse === 'function') {
          const res = h.pulse(Math.max(strongMag, weakMag), dur);
          if (res && typeof res.catch === 'function') {
            res.catch(() => {});
          }
        }
      }
    } catch (_) {
      // Silently ignore unsupported vibration hardware / browser policies
    }
  }

  getGamepadCount() {
    return this._connectedGamepads.length;
  }

  consumeKonami() {
    if (!this._konamiTriggered) return false;
    this._konamiTriggered = false;
    return true;
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown);
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('mouseup', this._onMouseUp);
      window.removeEventListener('blur', this._onBlur);
      window.removeEventListener('gamepadconnected', this._onGamepadConnected);
      window.removeEventListener('gamepaddisconnected', this._onGamepadDisconnected);
    }

    if (this.canvas) {
      this.canvas.removeEventListener('mousedown', this._onMouseDown);
      this.canvas.removeEventListener('contextmenu', this._onContextMenu);
      this.canvas.removeEventListener('wheel', this._onWheel);
      this.canvas.removeEventListener('touchstart', this._onTouchStart);
      this.canvas.removeEventListener('touchmove', this._onTouchMove);
      this.canvas.removeEventListener('touchend', this._onTouchEnd);
      this.canvas.removeEventListener('touchcancel', this._onTouchEnd);
    }

    this._keysHeld.clear();
    this._mouseButtons.clear();
    this._virtualHeld.clear();
    this._connectedGamepads = [];
  }
}
