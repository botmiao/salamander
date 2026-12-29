// Shared game configuration, biomes, weapons, roguelite buffs, synergies,
// difficulty curves, and gameplay laboratory presets for SALAMANDER XXI.

export const BIOMES = [
  {
    key: 'bio',
    name: '生物腔体 · BIO-ORGANIC HIVE',
    short: '生物腔体',
    prefCamera: 'chase',
    accent: '#f43f5e',
    accentHex: 0xf43f5e,
    fogHex: 0x1b060f,
    lightHex: 0xfda4af,
    bgHex: 0x0b0206,
    bossType: 0,
    bossName: 'GOLEM · 生命脑魔',
    bgm: 'stage0'
  },
  {
    key: 'solar',
    name: '太阳日珥 · SOLAR PROMINENCE',
    short: '太阳日珥',
    prefCamera: 'top',
    accent: '#f97316',
    accentHex: 0xf97316,
    fogHex: 0x240b03,
    lightHex: 0xfde047,
    bgHex: 0x100403,
    bossType: 1,
    bossName: 'SOLAR WYRM · 炎龙核心',
    bgm: 'stage1'
  },
  {
    key: 'fortress',
    name: '泽洛斯要塞 · ZELOS FORTRESS',
    short: '泽洛斯要塞',
    prefCamera: 'side',
    accent: '#38bdf8',
    accentHex: 0x38bdf8,
    fogHex: 0x061124,
    lightHex: 0x7dd3fc,
    bgHex: 0x030712,
    bossType: 2,
    bossName: 'ZELOS CORE · 核心战舰',
    bgm: 'stage2'
  },
  {
    key: 'cryo',
    name: '冰晶裂隙 · CRYO-CRYSTAL RIFT',
    short: '冰晶裂隙',
    prefCamera: 'chase',
    accent: '#22d3ee',
    accentHex: 0x22d3ee,
    fogHex: 0x051a24,
    lightHex: 0xcffafe,
    bgHex: 0x020b12,
    bossType: 3,
    bossName: 'PRISM SOVEREIGN · 冰棱主宰',
    bgm: 'stage1'
  },
  {
    key: 'void',
    name: '奇点黑洞 · SINGULARITY ABYSS',
    short: '奇点黑洞',
    prefCamera: 'top',
    accent: '#a855f7',
    accentHex: 0xa855f7,
    fogHex: 0x130824,
    lightHex: 0xe9d5ff,
    bgHex: 0x06020e,
    bossType: 4,
    bossName: 'EVENT HORIZON · 视界奇点',
    bgm: 'stage2'
  },
  {
    key: 'forge',
    name: '熔核锻造炉 · OBSIDIAN FORGE',
    short: '熔核锻造炉',
    prefCamera: 'side',
    accent: '#ef4444',
    accentHex: 0xef4444,
    fogHex: 0x210707,
    lightHex: 0xfca5a5,
    bgHex: 0x0d0304,
    bossType: 1,
    bossName: 'VULCAN WYRM · 熔岩魔龙',
    bgm: 'stage0'
  }
];

export const WEAPONS = [
  {
    id: 'pulse',
    name: '脉冲双联炮 · TWIN PULSE',
    short: '脉冲炮',
    color: '#38bdf8',
    hex: 0x38bdf8,
    desc: '高射速等离子双联脉冲，全能均衡的泛用主炮。',
    fireRate: 1.0,
    dmg: 1.0
  },
  {
    id: 'laser',
    name: '穿透光束 · HYPER LASER',
    short: '激光束',
    color: '#60a5fa',
    hex: 0x60a5fa,
    desc: '高速穿透高能光束，可贯穿直线敌阵与重甲护盾。',
    fireRate: 0.72,
    dmg: 1.45
  },
  {
    id: 'lightning',
    name: '链式雷电 · ARC LIGHTNING',
    short: '链式雷',
    color: '#a855f7',
    hex: 0xa855f7,
    desc: '在相邻敌机间自动跳转的高压连锁电弧，清群利器。',
    fireRate: 0.88,
    dmg: 1.15
  },
  {
    id: 'blackhole',
    name: '奇点黑洞炮 · SINGULARITY',
    short: '黑洞炮',
    color: '#c084fc',
    hex: 0xc084fc,
    desc: '发射引力奇点球，牵引周围敌机并造成持续坍缩撕裂。',
    fireRate: 0.45,
    dmg: 2.3
  },
  {
    id: 'ripple',
    name: '波动环炮 · RIPPLE RING',
    short: '波动环',
    color: '#22d3ee',
    hex: 0x22d3ee,
    desc: '不断扩张的等离子能量环，广域覆盖立体空域。',
    fireRate: 0.78,
    dmg: 1.25
  }
];

export const BUFF_POOL = [
  {
    id: 'firerate',
    icon: '⚡',
    name: '量子超频',
    rarity: 'tactical',
    tag: '战术',
    desc: '主武器射速 +22%，弹道速度 +15%，火力覆盖更绵密。'
  },
  {
    id: 'damage',
    icon: '🔥',
    name: '等离子穿甲',
    rarity: 'tactical',
    tag: '战术',
    desc: '全武器伤害 +28%，更快击破 Boss 护盾与重装部位。'
  },
  {
    id: 'chrono',
    icon: '⏱',
    name: '时间延展',
    rarity: 'elite',
    tag: '精锐',
    desc: '子弹时间持续 +1.5 秒，过载充能效率 +35%。'
  },
  {
    id: 'graze',
    icon: '🧲',
    name: '磁能反击场',
    rarity: 'elite',
    tag: '精锐',
    desc: '擦弹范围 +40%，每次擦弹额外发射反击微弹并充能 +4%。'
  },
  {
    id: 'shield',
    icon: '🛡',
    name: '纳米再生盾',
    rarity: 'tactical',
    tag: '战术',
    desc: '立即补满护盾，护盾上限 +2，每进新星域自动修复 2 层。'
  },
  {
    id: 'swarm',
    icon: '🚀',
    name: '蜂群微导弹',
    rarity: 'elite',
    tag: '精锐',
    desc: '周期性自动齐射高追踪微型等离子导弹锁定敌机。'
  },
  {
    id: 'overopt',
    icon: '💠',
    name: '子机超载核心',
    rarity: 'legend',
    tag: '传说',
    desc: '立即 +1 台子机（上限突破至 6 台），子机伤害提升至 100%！'
  },
  {
    id: 'nova',
    icon: '💥',
    name: '连锁爆裂弹',
    rarity: 'elite',
    tag: '精锐',
    desc: '击毁敌机时触发等离子冲击波，对周围敌机造成溅射伤害。'
  },
  {
    id: 'purge',
    icon: '🌀',
    name: '时停净界',
    rarity: 'legend',
    tag: '传说',
    desc: '发动子弹时间时清除全屏敌弹转化为双倍高分并修复 1 层护盾！'
  },
  {
    id: 'crit',
    icon: '🎯',
    name: '弱点狙击',
    rarity: 'tactical',
    tag: '战术',
    desc: '获得 +22% 暴击率，暴击造成 2.1 倍伤害并迸发金色电弧。'
  },
  {
    id: 'flare_plus',
    icon: '✨',
    name: '热诱弹扩容',
    rarity: 'tactical',
    tag: '战术',
    desc: '干扰弹上限 +2，冷却缩短 35%，诱偏敌方追踪导弹并附带 EMP 冲击。'
  },
  {
    id: 'barrel_master',
    icon: '🔄',
    name: '滚筒偏转大师',
    rarity: 'elite',
    tag: '精锐',
    desc: '桶滚无敌帧延长 +35%，冷却缩短 30%，成功偏转敌弹反弹双倍伤害。'
  }
];

export const SYNERGIES = [
  {
    id: 'storm_swarm',
    name: '雷暴蜂群 · STORM SWARM',
    icon: '🌩',
    requires: ['firerate', 'swarm'],
    desc: '蜂群微导弹附带链式高压电弧，命中后在周围敌机间弹射传导！'
  },
  {
    id: 'prism_singularity',
    name: '棱镜奇点 · PRISM SINGULARITY',
    icon: '🌌',
    requires: ['damage', 'crit'],
    desc: '暴击时撕裂局部引力场，对周围目标造成额外范围穿甲爆发！'
  },
  {
    id: 'absolute_reflect',
    name: '绝对反射 · ABSOLUTE REFLECT',
    icon: '🪞',
    requires: ['barrel_master', 'graze'],
    desc: '滚筒偏转与擦弹半径翻倍，反射弹幕自动锁定敌机弱点并高速充能！'
  },
  {
    id: 'chrono_overload',
    name: '时空超载 · CHRONO OVERLOAD',
    icon: '⏳',
    requires: ['chrono', 'purge'],
    desc: '子弹时间期间武器射速与伤害额外 +40%，净界清弹回复大量过载能量！'
  }
];

export const DIFF_CONFIG = {
  story: {
    enemyHp: 0.72,
    bulletSpd: 0.72,
    fireRate: 0.65,
    startLives: 5,
    startShield: 3,
    waveGap: 1.95,
    label: '轻松'
  },
  normal: {
    enemyHp: 0.94,
    bulletSpd: 0.92,
    fireRate: 0.9,
    startLives: 4,
    startShield: 2,
    waveGap: 1.65,
    label: '标准'
  },
  arcade: {
    enemyHp: 1.2,
    bulletSpd: 1.12,
    fireRate: 1.18,
    startLives: 3,
    startShield: 0,
    waveGap: 1.42,
    label: '街机'
  },
  hell: {
    enemyHp: 1.48,
    bulletSpd: 1.28,
    fireRate: 1.48,
    startLives: 3,
    startShield: 0,
    waveGap: 1.18,
    label: '弹幕'
  }
};

export const LAB_PRESETS = {
  standard: {
    id: 'standard',
    label: '标准次世代',
    desc: '均衡的 3D 街机体验，全机制开启，适合首次出击。',
    values: {
      enemyBulletSpeed: 1.0,
      enemyDensity: 1.0,
      playerDamageMult: 1.0,
      startLives: 4,
      startShield: 2,
      enableBarrelRoll: true,
      enableLockOn: true,
      enableEnemyLock: true,
      enableFlares: true,
      enableSpecialWeapons: true,
      enableRoguelite: true,
      enableBossParts: true,
      enableEscape: true,
      enableBulletTime: true,
      diff: 'normal'
    }
  },
  musou: {
    id: 'musou',
    label: '无双割草',
    desc: '海量敌群 × 超高火力 × 充裕护盾，畅爽清屏收割快感。',
    values: {
      enemyBulletSpeed: 0.78,
      enemyDensity: 1.6,
      playerDamageMult: 1.8,
      startLives: 6,
      startShield: 4,
      enableBarrelRoll: true,
      enableLockOn: true,
      enableEnemyLock: false,
      enableFlares: true,
      enableSpecialWeapons: true,
      enableRoguelite: true,
      enableBossParts: true,
      enableEscape: true,
      enableBulletTime: true,
      diff: 'story'
    }
  },
  danmaku: {
    id: 'danmaku',
    label: '硬核弹幕',
    desc: '高速密集弹幕 × 极限擦弹反击，挑战王牌飞行员极限。',
    values: {
      enemyBulletSpeed: 1.35,
      enemyDensity: 1.35,
      playerDamageMult: 0.9,
      startLives: 3,
      startShield: 1,
      enableBarrelRoll: true,
      enableLockOn: true,
      enableEnemyLock: true,
      enableFlares: true,
      enableSpecialWeapons: true,
      enableRoguelite: true,
      enableBossParts: true,
      enableEscape: true,
      enableBulletTime: true,
      diff: 'hell'
    }
  }
};

export function createDefaultLabSettings(isMobile = false) {
  return {
    mode: '3d',
    preset: 'standard',
    cameraMode: 'auto',
    invertChaseY: false,
    cockpitAntiNausea: true,
    autoFire: !!isMobile,
    enableBarrelRoll: true,
    enableLockOn: true,
    enableEnemyLock: true,
    enableFlares: true,
    enableSpecialWeapons: true,
    enableRoguelite: true,
    enableBossParts: true,
    enableEscape: true,
    enableBulletTime: true,
    quality: isMobile ? 'medium' : 'high',
    rumbleStrength: 1.0,
    enemyBulletSpeed: 1.0,
    enemyDensity: 1.0,
    playerDamageMult: 1.0,
    startLives: 4,
    startShield: 2,
    players: 1,
    p1Ship: 'vic_viper',
    diff: 'normal',
    route: 'classic',
    konami: false
  };
}
