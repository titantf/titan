// LawFilter: the normalised form of the legacy LAW module parameters
// (`*_module_parameters`, `*_module_map`, `*_module_gamemode`), evaluated in
// game by `include/titan/law.inc` (`Law_FilterMatches`). Quests, challenges,
// community challenges, contract tasks and missions all store `filter`.
import { z } from "zod";

import { TF_CLASSES, TF_TEAMS } from "./vocabulary";

export const CompareSchema = z.object({
	op: z.enum(["eq", "gte", "lte"]),
	value: z.number(),
});
export type Compare = z.infer<typeof CompareSchema>;

const intList = z.array(z.number().int()).max(64);
const strList = z.array(z.string().min(1).max(128)).max(64);

/** `any`: at least one must match (when non-empty). `none`: none may match. */
const anyNone = <T extends z.ZodType>(list: T) =>
	z.object({ any: list.optional(), none: list.optional() });

const IdSet = anyNone(intList);
const NameSet = anyNone(strList);

/** `count` points within `seconds` (legacy `timer` / `stimer`). */
const CountWindow = z.object({
	count: z.number().int(),
	seconds: z.number().int(),
});

export const LawPlayerFilterSchema = z.object({
	classes: z.array(z.enum(TF_CLASSES)).max(9).optional(),
	/** TFCond ids: every `all` must be active, no `none` may be active. */
	conditions: z
		.object({ all: intList.optional(), none: intList.optional() })
		.optional(),
	state: z.enum(["alive", "dead"]).optional(),
	teams: z.array(z.enum(TF_TEAMS)).max(3).optional(),
	/** Weapon classnames (`tf_weapon_rocketlauncher`), case-insensitive. */
	weaponClasses: NameSet.optional(),
	/** Item definition indexes of the active weapon. */
	weapons: IdSet.optional(),
});
export type LawPlayerFilter = z.infer<typeof LawPlayerFilterSchema>;

export const LawTargetFilterSchema = LawPlayerFilterSchema.extend({
	/** Distance in legacy units (hammer units / 20). */
	distance: CompareSchema.optional(),
	/** `robot` = bots only, `human` = humans only. */
	kind: z.enum(["robot", "human"]).optional(),
	name: z
		.object({
			caseSensitive: z.boolean(),
			match: z.enum(["exact", "contains"]),
			value: z.string().max(64),
		})
		.optional(),
	/** Legacy default: the target must not be the actor (`self!ENEMY` → must be). */
	self: z.boolean().default(false),
	/** Legacy default: the target must be on another team (`sameteam!ENEMY` → same team). */
	sameTeam: z.boolean().default(false),
});
export type LawTargetFilter = z.infer<typeof LawTargetFilterSchema>;

export const LawCountsSchema = z.object({
	blue: CompareSchema.optional(),
	blueAlive: CompareSchema.optional(),
	enemyTeam: CompareSchema.optional(),
	enemyTeamAlive: CompareSchema.optional(),
	red: CompareSchema.optional(),
	redAlive: CompareSchema.optional(),
	team: CompareSchema.optional(),
	teamAlive: CompareSchema.optional(),
	total: CompareSchema.optional(),
	totalAlive: CompareSchema.optional(),
});

export const MapRuleSchema = z.object({
	caseSensitive: z.boolean().default(false),
	match: z.enum(["exact", "contains"]),
	pattern: z.string().min(1).max(128),
	/** MvM wave number that must (or, under `none`, must not) be current. */
	wave: z.number().int().min(0).optional(),
});
export type MapRule = z.infer<typeof MapRuleSchema>;

export const LawFilterSchema = z.object({
	counts: LawCountsSchema.optional(),
	/** Custom damage type (`additional` of the law call). */
	damageTypes: IdSet.optional(),
	gamemodes: NameSet.optional(),
	/** Custom kill type (`additional` of the law call). */
	killTypes: IdSet.optional(),
	maps: anyNone(z.array(MapRuleSchema).max(64)).optional(),
	placement: z
		.object({
			alive: z.number().int().min(0),
			scope: z.enum(["all", "my", "other"]),
		})
		.optional(),
	self: LawPlayerFilterSchema.optional(),
	/** Stateful (law engine): progress at most `count` points within `seconds` of the round start. */
	startTimer: CountWindow.optional(),
	/** Stateful (law engine): at most `max` points per life / per round. */
	streak: z
		.object({
			kind: z.enum(["onelife", "oneround"]),
			max: z.number().int().min(0),
		})
		.optional(),
	target: LawTargetFilterSchema.optional(),
	/** Stateful (law engine): at least `count` points within `seconds`. */
	timer: CountWindow.optional(),
	/** Filter format version. */
	v: z.literal(1).default(1),
});
export type LawFilter = z.infer<typeof LawFilterSchema>;
