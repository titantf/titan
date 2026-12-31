// The Attack on Teufort campaign (#1626). Its packs came over from the old
// site: nine classes and the game modes, five of the classes switched off and
// three of those without a step. The `challenges-ensure-aot-packs` job puts
// the rest in place, each part once:
//
// - a picture per pack, where staff set none (art/challenges/aot, see its
//   CREDITS.md);
// - the steps of Medic, Sniper and Spy (`Challenge.stepKey`, "aot/medic/heal"),
//   with goals the game servers count (titan-law) and the reward every other
//   class step pays;
// - three old steps whose rule could never count what their name says;
// - Heavy, Engineer, Medic, Sniper and Spy switched on, on the date of the
//   other class packs.
//
// Names, texts, rewards and the switch are staff's after that: a pack staff
// turn off stays off. The packs of the modes that came later are in
// ./aot-mode-packs.ts.
import {
	ChallengeModel,
	ChallengeRewardModel,
	ChallengeSetModel,
	LawModuleModel,
	type mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import type {
	LawFilter,
	LawPlayerFilter,
	LawTargetFilter,
} from "@hype/game-contract";

import { rewardItems } from "./season-pack";

type Id = mongoose.Types.ObjectId;

export const XP_ITEM = 2302;
const AOT_KEY = /^aot\//;
/** XP of one step, as the steps of the packs that were on. */
export const AOT_STEP_XP = 15_000;
/** When the packs of the other classes unlocked: none ranks before another. */
export const AOT_UNLOCK_AT = new Date("2020-05-02T00:00:00Z");

/** TF2 condition ids (TFCond). */
const UBERCHARGED = 5;
const JARATED = 24;
const SAPPED = 50;
/** TF2 custom kill and damage ids. */
const HEADSHOT = 1;
const BACKSTAB = 2;
const HEADSHOT_DECAPITATION = 51;

const SNIPER_RIFLES = [
	"tf_weapon_sniperrifle",
	"tf_weapon_sniperrifle_decap",
	"tf_weapon_sniperrifle_classic",
];

type AotClass = "medic" | "sniper" | "spy";

export interface AotStep {
	/** Law module code. */
	code: string;
	filter: LawFilter;
	/** `Challenge.stepKey`. */
	key: string;
	name: string;
	points: number;
}

/** Every Attack on Teufort pack, by the set id of the old site. */
export const PACKS = {
	"5cp-ad": 77,
	ctf: 79,
	demoman: 83,
	engineer: 85,
	heavy: 84,
	koth: 76,
	medic: 86,
	"night-of-the-attack": 74,
	payload: 78,
	pyro: 82,
	scout: 80,
	sniper: 87,
	soldier: 81,
	spy: 88,
} as const;

/** The packs that were never switched on. */
const NEW_PACKS = ["heavy", "engineer", "medic", "sniper", "spy"] as const;

export const imageOf = (pack: string) => `/art/challenges/aot/${pack}.webp`;

export const GAMEMODES: LawFilter["gamemodes"] = {
	any: ["*attack on teufort"],
};

export const ROBOT: LawTargetFilter = {
	kind: "robot",
	sameTeam: false,
	self: false,
};
/** An ubercharged robot takes no damage, so its hits do not count. */
export const HURT_ROBOT: LawTargetFilter = {
	...ROBOT,
	conditions: { none: [UBERCHARGED] },
};
const hurtRobotWith = (condition: number): LawTargetFilter => ({
	...ROBOT,
	conditions: { all: [condition], none: [UBERCHARGED] },
});

interface StepRule extends Omit<LawFilter, "gamemodes" | "self" | "v"> {
	weapons?: string[];
}

const alive = (cls: AotClass, weapons?: string[]): LawPlayerFilter => ({
	classes: [cls],
	state: "alive",
	...(weapons ? { weaponClasses: { any: weapons } } : {}),
});

/** One step: `[key, name, law code, goal, rule]`. */
type StepRow = [string, string, string, number, StepRule?];

const stepsFor = (cls: AotClass, title: string, rows: StepRow[]): AotStep[] => [
	...rows.map(([key, name, code, points, rule = {}]) => {
		const { weapons, ...rest } = rule;
		return {
			code,
			filter: {
				...rest,
				gamemodes: GAMEMODES,
				self: alive(cls, weapons),
				v: 1 as const,
			},
			key: `aot/${cls}/${key}`,
			name: `${name} as ${title}`,
			points,
		};
	}),
	// A dead player wins the wave too, as in the other class packs.
	...(
		[
			["waves", "Win Waves", "win_wave", 10],
			["missions", "Complete Missions", "complete_mission", 2],
		] as const
	).map(([key, name, code, points]) => ({
		code,
		filter: { gamemodes: GAMEMODES, self: { classes: [cls] }, v: 1 as const },
		key: `aot/${cls}/${key}`,
		name: `${name} as ${title}`,
		points,
	})),
];

/**
 * The steps of the packs that had none. The events of an ÜberCharge, a revive
 * and the Projectile Shield name no second player (or not always), so those
 * steps have no target rule: with one they would never count.
 */
export const AOT_STEPS: Readonly<Record<AotClass, readonly AotStep[]>> = {
	medic: stepsFor("medic", "Medic", [
		[
			"heal",
			"Heal Teammates",
			"heal",
			25_000,
			{ target: { sameTeam: true, self: false } },
		],
		["uber", "Deploy ÜberCharges", "deploy_ubercharge", 25],
		["revive", "Revive Teammates", "revive_player", 15],
		[
			"shield",
			"Block Damage with the Projectile Shield",
			"shield_damage",
			5000,
		],
		["assist", "Assist Robot Eliminations", "assist", 150, { target: ROBOT }],
	]),
	sniper: stepsFor("sniper", "Sniper", [
		["kill", "Eliminate Robots", "kill", 300, { target: ROBOT }],
		[
			"headshot-kill",
			"Headshot Eliminations",
			"kill",
			100,
			{
				killTypes: { any: [HEADSHOT, HEADSHOT_DECAPITATION] },
				target: ROBOT,
			},
		],
		[
			"headshot-damage",
			"Deal Headshot Damage",
			"headshot_damage",
			25_000,
			{ target: HURT_ROBOT },
		],
		[
			"rifle",
			"Deal Sniper Rifle Damage",
			"damage",
			50_000,
			{ target: HURT_ROBOT, weapons: SNIPER_RIFLES },
		],
		[
			"jarate",
			"Damage Jarated Robots",
			"damage",
			10_000,
			{ target: hurtRobotWith(JARATED) },
		],
	]),
	spy: stepsFor("spy", "Spy", [
		["kill", "Eliminate Robots", "kill", 300, { target: ROBOT }],
		[
			"backstab-kill",
			"Backstab Robots",
			"kill",
			100,
			{ killTypes: { any: [BACKSTAB] }, target: ROBOT },
		],
		[
			"backstab-damage",
			"Deal Backstab Damage",
			"damage",
			25_000,
			{ damageTypes: { any: [BACKSTAB] }, target: HURT_ROBOT },
		],
		[
			"sapped",
			"Damage Sapped Robots",
			"damage",
			5000,
			{ target: hurtRobotWith(SAPPED) },
		],
		[
			"revolver",
			"Deal Revolver Damage",
			"damage",
			10_000,
			{ target: HURT_ROBOT, weapons: ["tf_weapon_revolver"] },
		],
	]),
};

export interface EnsureAotResult {
	/** Keys of the steps that were added. */
	added: string[];
	/** Old steps whose rule was put right. */
	corrected: number;
	/** Packs switched on. */
	enabled: string[];
	/** Law codes or store items (legacy ids) the steps need and this database lacks. */
	missing: string[];
	/** Packs that got their picture. */
	pictures: string[];
}

interface SetRow {
	_id: Id;
	legacyId?: number | null;
}

async function addSteps(
	setId: Id,
	steps: readonly AotStep[],
	ids: { modules: ReadonlyMap<string, Id>; xp: Id }
): Promise<string[]> {
	try {
		await withTransaction(async (session) => {
			const made = await ChallengeModel.insertMany(
				steps.map((step) => ({
					authorId: null,
					filter: step.filter,
					lawModuleId: ids.modules.get(step.code),
					name: step.name,
					points: step.points,
					publishedAt: null,
					setId,
					stepKey: step.key,
					unlockAt: AOT_UNLOCK_AT,
				})),
				{ session }
			);
			await ChallengeRewardModel.insertMany(
				made.map((c) => ({
					challengeId: c._id,
					itemId: ids.xp,
					quantity: AOT_STEP_XP,
				})),
				{ session }
			);
		});
		return steps.map((step) => step.key);
	} catch (error) {
		// Another server added them at the same moment.
		if (isDuplicateKeyError(error)) {
			return [];
		}
		throw error;
	}
}

/**
 * Old steps that counted nothing, or something else than their name:
 * - 460 "Defend the Bomb": the game names no target for a bomb carrier kill,
 *   so its robot rule never matched;
 * - 512 "Heal Teammates as Engineer" counts building repairs;
 * - 513 "Sentry Eliminations" asked for a kill type of a damage event.
 */
async function correctSteps(
	setIds: Id[],
	modules: ReadonlyMap<string, Id>
): Promise<number> {
	const ours = { setId: { $in: setIds } };
	const bomb = await ChallengeModel.findOne(
		{ ...ours, legacyId: 460 },
		{ filter: 1 }
	).lean<{ _id: Id; filter?: Partial<LawFilter> | null }>();
	const done = await Promise.all([
		bomb?.filter?.target
			? ChallengeModel.updateOne(
					{ _id: bomb._id },
					{ $unset: { "filter.target": "" } }
				)
			: null,
		ChallengeModel.updateOne(
			{ ...ours, legacyId: 512, name: "Heal Teammates as Engineer" },
			{ $set: { name: "Repair Buildings as Engineer" } }
		),
		ChallengeModel.updateOne(
			{ ...ours, lawModuleId: modules.get("damage"), legacyId: 513 },
			{ $set: { lawModuleId: modules.get("kill") } }
		),
	]);
	return done.reduce((sum, result) => sum + (result?.modifiedCount ?? 0), 0);
}

async function setPictures(sets: ReadonlyMap<number, Id>): Promise<string[]> {
	const done = await Promise.all(
		Object.entries(PACKS).map(async ([pack, legacyId]) => {
			const _id = sets.get(legacyId);
			if (!_id) {
				return null;
			}
			const { modifiedCount } = await ChallengeSetModel.updateOne(
				{ _id, image: { $in: [null, ""] } },
				{ $set: { image: imageOf(pack) } }
			);
			return modifiedCount > 0 ? pack : null;
		})
	);
	return done.filter((pack) => pack !== null);
}

/** Switched on once: `unlockAt` is unset only while nobody ever did it. */
async function switchOn(setId: Id): Promise<boolean> {
	const waiting = { _id: setId, enabled: false, unlockAt: null };
	if (!(await ChallengeSetModel.exists(waiting))) {
		return false;
	}
	// A step without a date never unlocks.
	await ChallengeModel.updateMany(
		{ setId, unlockAt: null },
		{ $set: { unlockAt: AOT_UNLOCK_AT } }
	);
	const { modifiedCount } = await ChallengeSetModel.updateOne(waiting, {
		$set: { enabled: true, unlockAt: AOT_UNLOCK_AT },
	});
	return modifiedCount > 0;
}

/** The law modules and the XP item, or what this database lacks of them. */
async function lookUp(): Promise<
	{ modules: Map<string, Id>; xp: Id } | { missing: string[] }
> {
	const codes = [
		...new Set(
			Object.values(AOT_STEPS).flatMap((steps) => steps.map((s) => s.code))
		),
	];
	const rows = await LawModuleModel.find(
		{ code: { $in: codes } },
		{ _id: 1, code: 1 }
	).lean();
	const modules = new Map(rows.map((r) => [r.code, r._id as Id]));
	const lacking = codes.filter((code) => !modules.has(code));
	const items = await rewardItems([{ itemLegacyId: XP_ITEM, quantity: 1 }]);
	const xp = "items" in items ? items.items[0]?.itemId : undefined;
	if (lacking.length > 0 || !xp) {
		return { missing: xp ? lacking : [...lacking, String(XP_ITEM)] };
	}
	return { modules, xp };
}

/**
 * Puts what is missing of the campaign in place. Does nothing in a database
 * without the packs of the old site. Safe to run at any time and from two
 * servers at once.
 */
export async function ensureAotPacks(): Promise<EnsureAotResult> {
	const out: EnsureAotResult = {
		added: [],
		corrected: 0,
		enabled: [],
		missing: [],
		pictures: [],
	};
	const rows = await ChallengeSetModel.find(
		{ legacyId: { $in: Object.values(PACKS) } },
		{ _id: 1, legacyId: 1 }
	).lean<SetRow[]>();
	if (rows.length === 0) {
		return out;
	}
	const sets = new Map(rows.map((r) => [Number(r.legacyId), r._id]));
	out.pictures = await setPictures(sets);
	const found = await lookUp();
	if ("missing" in found) {
		out.missing = found.missing;
		return out;
	}
	out.corrected = await correctSteps(
		rows.map((r) => r._id),
		found.modules
	);
	const have = new Set(
		await ChallengeModel.distinct("stepKey", { stepKey: AOT_KEY })
	);
	for (const [cls, steps] of Object.entries(AOT_STEPS)) {
		const setId = sets.get(PACKS[cls as AotClass]);
		const lacking = steps.filter((step) => !have.has(step.key));
		if (setId && lacking.length > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: one pack at a time
			out.added.push(...(await addSteps(setId, lacking, found)));
		}
	}
	for (const pack of NEW_PACKS) {
		const setId = sets.get(PACKS[pack]);
		// biome-ignore lint/performance/noAwaitInLoops: one pack at a time
		if (setId && (await switchOn(setId))) {
			out.enabled.push(pack);
		}
	}
	return out;
}
