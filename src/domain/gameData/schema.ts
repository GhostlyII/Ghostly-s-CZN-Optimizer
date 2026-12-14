import { z } from 'zod';
import { ATTRIBUTE_IDS, CLASS_IDS, FINAL_STAT_IDS, RARITY_IDS, SLOT_IDS, STAT_IDS } from '../types';

export const zStatId = z.enum(STAT_IDS);
export const zSlotId = z.enum(SLOT_IDS);
export const zRarityId = z.enum(RARITY_IDS);
export const zAttributeId = z.enum(ATTRIBUTE_IDS);
export const zClassId = z.enum(CLASS_IDS);
export const zFinalStatId = z.enum(FINAL_STAT_IDS);
export const zConfidence = z.enum(['verified', 'single-source', 'community-opinion', 'estimate', 'unverified']);

export const zStatsFile = z.object({
  stats: z.array(
    z.object({
      id: zStatId,
      label: z.string(),
      longLabel: z.string(),
      percent: z.boolean(),
      decimals: z.number().int().min(0).max(3),
      group: z.string(),
      attribute: zAttributeId.optional(),
    }),
  ),
  attributes: z.array(z.object({ id: zAttributeId, name: z.string() })),
  classes: z.array(z.object({ id: zClassId, name: z.string() })),
  sources: z.array(z.string()),
  confidence: zConfidence,
});

export const zSlotsFile = z.object({
  slots: z.array(
    z.object({
      id: zSlotId,
      numeral: z.string(),
      name: z.string(),
      mainStats: z.array(zStatId).min(1),
      fixedMainStat: z.boolean(),
    }),
  ),
  substatPool: z.array(zStatId).min(1),
  rules: z.array(z.string()),
  sources: z.array(z.string()),
  confidence: zConfidence,
});

export const zRaritiesFile = z.object({
  rarities: z.array(
    z.object({
      id: zRarityId,
      name: z.string(),
      color: z.string(),
      maxLevel: z.number().int().min(1).max(30),
      startingSubstats: z.number().int().min(0).max(4),
      maxSubstats: z.number().int().min(1).max(4),
      substatUpgrades: z.number().int().min(0),
    }),
  ),
  enhancementRule: z.string(),
  sources: z.array(z.string()),
  confidence: zConfidence,
});

const zRange2 = z.tuple([z.number(), z.number()]);
const zRoll = z.object({ min: z.number(), max: z.number(), step: z.number().positive() });

export const zStatTablesFile = z.object({
  mainStatRanges: z.object({
    description: z.string(),
    values: z.partialRecord(zStatId, z.object({ uncommon: zRange2, rare: zRange2, legendary: zRange2 }).partial()),
    sources: z.array(z.string()),
    confidence: zConfidence,
  }),
  substatRolls: z.object({
    description: z.string(),
    values: z.partialRecord(zStatId, z.object({ uncommon: zRoll, rare: zRoll, legendary: zRoll }).partial()),
    sources: z.array(z.string()),
    confidence: zConfidence,
  }),
});

const zSetEffect = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stat'), stat: zStatId, value: z.number() }),
  z.object({
    kind: z.literal('conditionalStat'),
    stat: zStatId,
    value: z.number(),
    condition: z.string(),
    defaultUptime: z.number().min(0).max(1),
    appliesTo: z.enum(['dot', 'extraAttack']).optional(),
    attribute: zAttributeId.optional(),
  }),
  z.object({
    kind: z.literal('damageAmount'),
    value: z.number(),
    condition: z.string(),
    defaultUptime: z.number().min(0).max(1),
    scope: z.literal('team').optional(),
    appliesTo: z.enum(['extraAttack', 'dot']).optional(),
    attribute: zAttributeId.optional(),
  }),
]);

export const zSet = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  aliases: z.array(z.string()),
  pieces: z.union([z.literal(2), z.literal(4)]),
  effectText: z.string(),
  effects: z.array(zSetEffect),
  farmedIn: z.string().nullable(),
  sources: z.array(z.string()),
  confidence: zConfidence,
  note: z.string().optional(),
});
export const zSetsFile = z.object({ description: z.string().optional(), sets: z.array(zSet) });

const zArchiveBlock = z.object({ atk: z.number(), def: z.number(), hp: z.number(), critRate: z.number(), critDmg: z.number() });

export const zCharacter = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  rarity: z.union([z.literal(4), z.literal(5)]),
  class: zClassId,
  attribute: zAttributeId,
  faction: z.string().nullable(),
  status: z.literal('released'),
  released: z.string().nullable().optional(),
  baseStats: z
    .object({
      level: z.number().int(),
      hp: z.number().positive(),
      def: z.number().positive(),
      atk: z.number().positive(),
      sources: z.array(z.string()),
      confidence: zConfidence,
    })
    .nullable(),
  level1Stats: z
    .object({ atk: z.number(), def: z.number(), hp: z.number(), sources: z.array(z.string()), confidence: zConfidence })
    .optional(),
  archiveStats: z
    .object({
      level1: zArchiveBlock,
      max: zArchiveBlock.extend({ level: z.number().int() }),
      sources: z.array(z.string()),
      confidence: zConfidence,
    })
    .optional(),
  potentials: z.array(
    z.object({
      rank: z.string(),
      name: z.string(),
      description: z.string(),
      stat: z
        .object({ stat: zStatId, perLevel: z.number().positive(), max: z.number().positive(), levels: z.number().int().positive() })
        .optional(),
      inferred: z.string().optional(),
    }),
  ),
  egoManifest: z.array(z.object({ rank: z.string(), name: z.string(), description: z.string() })),
  sources: z.array(
    z.object({
      source: z.string(),
      url: z.string().optional(),
      archived: z.string().optional(),
      pageUpdated: z.string().nullable().optional(),
      buildUpdate: z.string().nullable().optional(),
      tab: z.string().optional(),
      retrieved: z.string().optional(),
    }),
  ),
  dataGaps: z.array(z.string()).optional(),
});
export const zCharactersFile = z.object({ characters: z.array(zCharacter) });

export const zPartnerConditionalsFile = z.object({
  description: z.string().optional(),
  curated: z.string(),
  source: z.string(),
  effects: z.array(
    z.object({
      partnerId: z.string(),
      valueKey: z.string(),
      stat: z.enum(['critRate', 'critDmg']),
      stacks: z.number().int().min(1),
      defaultUptime: z.number().min(0).max(1),
      condition: z.string().min(1),
    }),
  ),
});

export const KIT_TAGS = ['draw', 'ap', 'discard', 'retain', 'additive', 'multiplicative', 'vulnerable', 'shield', 'heal', 'attacks', 'extraHit', 'dot'] as const;
export const zKitTag = z.enum(KIT_TAGS);
export type KitTag = z.infer<typeof zKitTag>;

export const zTeamsFile = z.object({
  note: z.string().optional(),
  retrieved: z.record(z.string(), z.string().nullable()),
  teams: z.array(
    z.object({
      source: z.string(),
      name: z.string().min(1).nullable(),
      tier: z.string().regex(/^T\d+(\.\d+)?$/).nullable(),
      rank: z.number().int().min(0).nullable().optional(),
      ranks: z.record(z.string(), z.number().int().min(0)).optional(),
      members: z.array(z.string()).min(2).max(4),
      pages: z.array(z.string()),
      sourceRank: z.number().int().min(0).optional(),
      recommendationId: z.string().optional(),
      bossId: z.string().optional(),
      phase: z.number().int().min(1).optional(),
      season: z.number().int().min(1).optional(),
    }),
  ),
  roles: z.record(z.string(), z.array(z.object({ label: z.string().min(1), category: z.enum(['draw', 'buff', 'ap', 'shield', 'heal', 'dps', 'subdps', 'other']), members: z.array(z.string()) }))).default({}),
  mainDps: z.record(z.string(), z.number().int().min(0).max(3)).default({}),
  supportRoles: z.record(z.string(), z.array(z.enum(['draw', 'buff', 'ap', 'shield', 'heal']))).default({}),
  /** Sproot's unit-purpose sheet: role column -> characters. */
  unitRoles: z.record(z.string(), z.array(z.string())).default({}),
  /** Prydwen's named synergy partners per character. */
  synergies: z.record(z.string(), z.array(z.string())).default({}),
  /** What each kit needs from teammates and gives them (Prydwen's reviews, review-kits.json). */
  kits: z.record(z.string(), z.object({ needs: z.array(zKitTag), gives: z.array(zKitTag), avoid: z.array(zKitTag).default([]) })).default({}),
  /** Damage dealers recommended last whatever their tier or release order (the owner's call, team-roles.json). */
  lastPriority: z.array(z.string()).default([]),
});

const zShare = z.number().min(0).max(1);
export const zCharacterFocusFile = z.object({
  source: z.string(),
  version: z.string(),
  note: z.string().optional(),
  characters: z.record(
    z.string(),
    z.object({
      name: z.string(),
      extraAttack: zShare,
      agony: zShare,
      fracture: zShare,
      dot: zShare,
      setShares: z.record(z.string(), zShare),
      /** Present when these shares are not Vribbels' (a character Vribbels does not cover yet): where they come from. */
      estimate: z.string().optional(),
    }),
  ),
});

export const zStatGoalsFile = z.object({
  description: z.string().optional(),
  source: z.string(),
  curated: z.string(),
  goals: z.array(
    z.object({
      characterId: z.string(),
      stat: zFinalStatId,
      min: z.number().positive(),
      default: z.enum(['on', 'off']),
      /** The guide's wording (kept privately since 2026-10-23; no guide text in the app). */
      quote: z.string().optional(),
      /** The game's own Potential text or how the value was checked. */
      note: z.string().optional(),
    }),
  ),
});

const zPriority = z.object({
  raw: z.string(),
  tiers: z.array(z.object({ stats: z.array(zStatId).min(1), rel: z.enum(['>', '>=', '>>', '>>>']).nullable() })),
});

export const zProfile = z.object({
  id: z.string().min(1),
  characterId: z.string(),
  name: z.string().min(1),
  source: z.string(),
  sourceUrl: z.string().optional(),
  sourceNote: z.string().optional(),
  confidence: zConfidence,
  role: z.enum(['dps-atk', 'dps-def', 'support']),
  defaultObjective: z.enum(['damage', 'weighted', 'shield', 'hp']),
  supportGoal: z.enum(['shield', 'weighted']).optional(),
  setOptions: z.array(
    z.object({
      label: z.string(),
      relativeScore: z.number().nullable(),
      sets: z.array(z.object({ setId: z.string(), pieces: z.number().int().min(1).max(6) })),
      flexPairs: z.number().int().min(0),
      comment: z.string(),
    }),
  ),
  mainStats: z.object({ ideal: zPriority.nullable().optional(), desire: zPriority.nullable().optional(), imagination: zPriority.nullable().optional() }),
  substats: zPriority.nullable(),
  targets: z.array(z.object({ stat: zFinalStatId, min: z.number().optional(), max: z.number().optional(), note: z.string() })),
  notes: z.array(z.string()),
  damageMix: z.object({
    extraAttack: z.number().min(0).max(1),
    dot: z.number().min(0).max(1),
    estimate: z.boolean(),
    why: z.string(),
  }),
  custom: z.boolean().optional(),
  basedOn: z.string().nullable().optional(),
  updatedAt: z.string().optional(),
});
export const zProfilesFile = z.object({ profiles: z.array(zProfile) });

export const zSourcesFile = z.object({
  sources: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      /** Optional only for sources with no web page (values typed from in-game screens). */
      url: z.string().regex(/^https:\/\//).optional(),
      type: z.string(),
      retrieved: z.string(),
      archived: z.string().optional(),
      pageUpdated: z.string().optional(),
      method: z.string().optional(),
      notes: z.string().optional(),
    }),
  ),
});

const zFormulaValue = z.object({ value: z.number(), sources: z.array(z.string()), confidence: zConfidence, note: z.string() });
export const zFormulasFile = z.object({
  description: z.string(),
  baseCritRate: zFormulaValue,
  baseCritDmg: zFormulaValue,
  baseEgoRecovery: zFormulaValue,
  statFormula: z.object({
    text: z.string(),
    partnerFlatScaledByMemoryPct: z.boolean(),
    partnerFlatScaledByMemoryPctNote: z.string(),
    sources: z.array(z.string()),
    confidence: zConfidence,
  }),
  rounding: z.object({ mode: z.literal('none'), note: z.string() }),
  damage: z.object({
    atkCoefficient: z.number().positive(),
    defBased: z.object({ atkCoefficient: z.number().nonnegative(), defCoefficient: z.number().nonnegative() }),
    critModel: z.enum(['displayedIsTotalMultiplier', 'bonusAddedToOne']),
    critModelNote: z.string(),
    elementalAdvantage: z.number(),
    vulnerable: z.number(),
    weakness: z.number(),
    sources: z.array(z.string()),
    confidence: zConfidence,
  }),
  shieldHeal: z.object({
    coefficient: z.number().positive(),
    additionalDefEfficiency: z.number().min(0).max(1),
    text: z.string(),
    sources: z.array(z.string()),
    confidence: zConfidence,
  }),
  setBonusStacking: z.object({ mode: z.enum(['once', 'perThreshold']), note: z.string(), sources: z.array(z.string()), confidence: zConfidence }),
});

/** data/game/game-tables.json: values read from the game's own data tables (import_game_tables.py). */
const zTriple = z.array(z.number()).length(3);
/** One effect of a character's Potential 7 (see calc/kit.ts). */
export const zPotential7Effect = z.object({
  id: z.string(),
  check: z.enum(['atk', 'def', 'hp', 'critRate', 'critDmg', 'egoRecovery', 'extraDmg', 'dotDmg']).nullable(),
  threshold: z.number(),
  add: z.number().optional(),
  perExcess: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('stat'), stat: zStatId }),
    z.object({ kind: z.literal('skill'), skillEffects: z.array(z.string()), extraAttack: z.boolean().optional() }),
    z.object({ kind: z.literal('card'), id: z.string() }),
    z.object({ kind: z.literal('unsupported'), id: z.string() }),
  ]),
});
export const zGameTablesFile = z.object({
  source: z.object({ id: z.string(), rip: z.string() }),
  characters: z.record(
    z.string(),
    z.object({
      level1: zTriple,
      level60: zTriple,
      /** Base stats at any level and Promotion: start + level[L] + promotion[A] (2026-10-25). */
      growth: z.object({ start: zTriple, level: z.array(zTriple), promotion: z.array(zTriple) }).optional(),
    }),
  ),
  /** Protos Synchronization stages: Captain level needed, the level and Potential level they lift to. */
  synchro: z.array(z.object({ stage: z.number(), captainLevel: z.number(), level: z.number(), potential: z.number() })).optional(),
  partnerGrowth: z.record(z.string(), z.object({ start: zTriple, levelTable: z.string(), ascendTable: z.string() })),
  partnerLevelTables: z.record(z.string(), z.array(zTriple)),
  partnerAscendTables: z.record(z.string(), z.array(zTriple)),
  partnerPassives: z.record(z.string(), z.array(z.string()).length(5)),
  affinity: z.array(zTriple),
  mainStats: z.record(z.string(), z.record(z.string(), z.object({ base: z.number(), perLevel: z.number() }))),
  substatWeights: z.record(z.string(), z.number()),
  recommendations: z
    .record(z.string(), z.object({ sets: z.array(z.array(z.string())), mainStats: z.object({ ideal: z.array(zStatId), desire: z.array(zStatId), imagination: z.array(zStatId) }), substats: z.array(zStatId), validSubCount: z.number().int().positive().optional() }))
    .optional(),
  potential7: z.record(z.string(), z.object({ text: z.string(), effects: z.array(zPotential7Effect) })).optional(),
  /** Total EXP to reach each level (index = level), partners by rarity and characters by rarity. */
  /** Total friendship EXP to reach each Affinity level (index = level). */
  affinityExp: z.array(z.number()).optional(),
  levelExp: z.object({ partner: z.record(z.string(), z.array(z.number())), character: z.record(z.string(), z.array(z.number())) }).optional(),
});

export const zMetaFile = z.object({
  schemaVersion: z.number().int(),
  dataVersion: z.string(),
  compiledOn: z.string(),
  gameState: z.string(),
  /** The game patch this data is for, "<season>.<chapter>"; the app's version starts with it. */
  gamePatch: z.string().regex(/^\d+\.\d+$/),
  description: z.string(),
  confidenceLevels: z.record(z.string(), z.string()),
  maintenance: z.string(),
});

const zFlat = z.object({ atk: z.number().min(0), def: z.number().min(0), hp: z.number().min(0) });
/** Values for limit breaks 0-4; null = not known yet (only for partners typed from in-game screens). */
const zByLimitBreak = z.array(z.number().finite().nullable()).length(5).refine((v) => v[0] !== null, 'limit break 0 must be known');

export const zPartnerDef = z.object({
  id: z.string().min(1),
  gameId: z.number().int(),
  name: z.string().min(1),
  rarity: z.union([z.literal(3), z.literal(4), z.literal(5)]),
  class: zClassId,
  levelStatsL60: zFlat.nullable(),
  fixedStats: zFlat,
  ascendHpOnly: z.boolean(),
  passive: z.object({ name: z.string(), template: z.string(), values: z.record(z.string(), zByLimitBreak) }),
  statBonuses: z.array(z.object({ stat: z.enum(['atkPct', 'defPct', 'hpPct']), byLimitBreak: zByLimitBreak })),
  ego: z.object({ name: z.string(), cost: z.number().int().min(0), description: z.string().nullable() }),
  portrait: z.string(),
  sources: z.array(z.string()).min(1),
  confidence: zConfidence,
  notes: z.string().optional(),
});
export const zPartnersFile = z.object({ description: z.string().optional(), partners: z.array(zPartnerDef) });

const zPartnerRec = z.object({
  partnerId: z.string(),
  source: z.string(),
  kind: z.enum(['signature', 'class-standard', 'ranked']),
  rank: z.number().int().optional(),
  ego: z.number().int().min(0).max(4).optional(),
  note: z.string(),
});
export const zPartnerRecsFile = z.object({
  description: z.string().optional(),
  partnerComments: z.array(z.object({ partnerId: z.string(), section: z.string().nullable(), comment: z.string() })),
  byCharacter: z.record(z.string(), z.array(zPartnerRec)),
  unresolved: z.array(z.string()).default([]),
});

const zImagePath = z.string().regex(/^[a-z0-9_-]+\/[A-Za-z0-9_.-]+\.(png|webp)$/).nullable();
export const zAssetsFile = z.object({
  description: z.string().optional(),
  source: z.object({ id: z.string(), url: z.string(), retrieved: z.string() }),
  ownerAssets: z.object({ folder: z.string(), imported: z.string(), script: z.string() }).optional(),
  characters: z.record(z.string(), z.object({ gameId: z.number().int().nullable(), portrait: zImagePath, wide: zImagePath.optional(), full: zImagePath.optional(), class: zImagePath.optional(), standing: zImagePath.optional(), collapse: zImagePath.optional(), collapse2: zImagePath.optional() })),
  sets: z.record(z.string(), z.object({ gameId: z.number().int().nullable(), icon: zImagePath, pieces: z.partialRecord(zSlotId, z.string()) })),
  partners: z.record(z.string(), z.object({ gameId: z.number().int(), portrait: zImagePath, wide: zImagePath.optional(), banner: zImagePath.optional(), standing: zImagePath.optional() })),
  attributes: z.partialRecord(zAttributeId, zImagePath),
  classes: z.record(z.string(), z.string()).default({}),
  ranks: z.record(z.string(), z.string()).default({}),
  missing: z.object({ characters: z.array(z.string()), sets: z.array(z.string()), setPieces: z.array(z.string()), partners: z.array(z.string()) }),
});

/** A user-imported game data override: any subset of the files, merged by id. */
export const zGameDataOverride = z.object({
  kind: z.literal('czno-gamedata-override'),
  version: z.number().int().min(1),
  dataVersion: z.string().optional(),
  description: z.string().optional(),
  characters: z.array(zCharacter).optional(),
  profiles: z.array(zProfile).optional(),
  sets: z.array(zSet).optional(),
  partners: z.array(zPartnerDef).optional(),
  formulas: zFormulasFile.partial().optional(),
});
export type GameDataOverride = z.infer<typeof zGameDataOverride>;
