// One-time data step (titantf/titan#370): the first daily contracts only
// Titan+ members get. Each asks the same as a normal one and pays more
// (`QUESTS.plus`). They count what the servers report already. A marker in
// `data_migrations` makes a re-run a no-op, so what staff change or remove
// stays that way.
//
// The first deploy added them without a rule, so ten of them never
// counted in game (titantf/titan#1881). `fillPlusRulesOnce` gives them theirs.
// The one for boss damage listened for `boss_damage`, which the servers send
// only for bosses that are not players (titantf/titan#3676): `fixPlusBossOnce`.
import {
	GameQuestDefModel,
	LawModuleModel,
	mongoose,
	QuestModel,
} from "@hype/db";
import { QUESTS } from "@hype/game-contract";

export const PLUS_DAILIES_ID = "plus-dailies-370";
export const PLUS_RULES_ID = "plus-dailies-rules-1881";
export const PLUS_BOSS_ID = "plus-dailies-boss-3676";

/** The rules of the normal contracts with the same objective. */
const ANY = { v: 1 } as const;
const OPPONENT = { kind: "human", sameTeam: false, self: false } as const;
/** Not while the target is under an ÜberCharge (condition 5). */
const HURT = { conditions: { none: [5] } } as const;
const TEAMMATE = {
	target: { sameTeam: true, self: false },
	v: 1,
} as const;
/** The boss is a player here, so damage to it is `damage`. */
const BOSS = {
	gamemodes: { any: ["*freak fortress", "*vs saxton hale"] },
	self: { teams: ["red"] },
	target: { ...HURT, sameTeam: false, self: false, teams: ["blue"] },
	v: 1,
} as const;

export const PLUS_BOSS_QUEST_ID = "370000000000000000000006";

/** `id` is fixed, so two replicas that run this at once add one row. */
export const PLUS_DAILIES = [
	{
		code: "kill",
		description: "Eliminate Opponents",
		filter: { target: OPPONENT, v: 1 },
		goal: 20,
		hard: false,
		id: "370000000000000000000001",
	},
	{
		code: "kill",
		description: "Eliminate Opponents",
		filter: { target: OPPONENT, v: 1 },
		goal: 40,
		hard: true,
		id: "370000000000000000000002",
	},
	{
		code: "damage",
		description: "Deal Damage to Opponents",
		filter: { target: { ...OPPONENT, ...HURT }, v: 1 },
		goal: 5000,
		hard: false,
		id: "370000000000000000000003",
	},
	{
		code: "damage_tank",
		description: "Deal Damage to Tanks",
		filter: ANY,
		goal: 100_000,
		hard: false,
		id: "370000000000000000000004",
	},
	{
		code: "destroy_tank",
		description: "Destroy Tanks",
		filter: ANY,
		goal: 10,
		hard: false,
		id: "370000000000000000000005",
	},
	{
		code: "damage",
		description: "Deal Damage to Bosses",
		filter: BOSS,
		goal: 50_000,
		hard: true,
		id: PLUS_BOSS_QUEST_ID,
	},
	{
		code: "kill_bomb_carrier",
		description: "Bomb Carrier Eliminations",
		filter: ANY,
		goal: 20,
		hard: false,
		id: "370000000000000000000007",
	},
	{
		code: "capture_point",
		description: "Capture Control Points",
		filter: ANY,
		goal: 7,
		hard: false,
		id: "370000000000000000000008",
	},
	{
		code: "heal",
		description: "Heal Teammates",
		filter: TEAMMATE,
		goal: 20_000,
		hard: false,
		id: "370000000000000000000009",
	},
	{
		code: "extinguish",
		description: "Extinguish Teammates",
		filter: TEAMMATE,
		goal: 20,
		hard: false,
		id: "37000000000000000000000a",
	},
	{
		code: "revive_player",
		description: "Revive Players",
		filter: { self: { state: "alive" }, v: 1 },
		goal: 10,
		hard: false,
		id: "37000000000000000000000b",
	},
	{
		code: "teleport",
		description: "Teleport Teammates",
		filter: ANY,
		goal: 30,
		hard: false,
		id: "37000000000000000000000c",
	},
	{
		code: "deploy_ubercharge",
		description: "Deploy Übercharges",
		filter: ANY,
		goal: 30,
		hard: false,
		id: "37000000000000000000000d",
	},
] as const;

interface Marker {
	_id: string;
	at: Date;
	changed: number;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

/**
 * Adds the contracts once. How many were added, or null when the step ran
 * before. Every write only inserts; the objective goes in first, so a contract
 * is never in the pool without one.
 */
export async function seedPlusDailiesOnce(): Promise<{
	changed: number;
} | null> {
	if (await markers().findOne({ _id: PLUS_DAILIES_ID })) {
		return null;
	}
	const modules = await LawModuleModel.find(
		{ code: { $in: PLUS_DAILIES.map((d) => d.code) } },
		{ code: 1 }
	).lean();
	const moduleIds = new Map(modules.map((m) => [m.code, m._id]));
	const now = new Date();
	const added = await Promise.all(
		PLUS_DAILIES.map(async ({ code, description, filter, goal, hard, id }) => {
			const _id = new mongoose.Types.ObjectId(id);
			const lawModuleId = moduleIds.get(code);
			await GameQuestDefModel.updateOne(
				{ questId: _id },
				{
					$setOnInsert: {
						code,
						...(lawModuleId && { lawModuleId }),
						retired: false,
						type: "",
					},
				},
				{ upsert: true }
			);
			const { upsertedCount } = await QuestModel.updateOne(
				{ _id },
				{
					$setOnInsert: {
						description,
						editedAt: now,
						enabled: true,
						filter,
						plusOnly: true,
						points: goal,
						reward: hard ? QUESTS.hardReward : QUESTS.normalReward,
					},
				},
				{ upsert: true }
			);
			return upsertedCount;
		})
	);
	const changed = added.reduce((sum, n) => sum + n, 0);
	await markers().updateOne(
		{ _id: PLUS_DAILIES_ID },
		{ $setOnInsert: { at: now, changed } },
		{ upsert: true }
	);
	return { changed };
}

/**
 * Gives the contracts that were added without a rule theirs, once. A rule
 * that is there stays, so what staff changed is kept.
 */
export async function fillPlusRulesOnce(): Promise<{
	changed: number;
} | null> {
	if (await markers().findOne({ _id: PLUS_RULES_ID })) {
		return null;
	}
	const results = await Promise.all(
		PLUS_DAILIES.map(({ filter, id }) =>
			QuestModel.updateOne(
				{ _id: new mongoose.Types.ObjectId(id), filter: null },
				{ $set: { filter } }
			)
		)
	);
	const changed = results.reduce((sum, r) => sum + r.modifiedCount, 0);
	await markers().updateOne(
		{ _id: PLUS_RULES_ID },
		{ $setOnInsert: { at: new Date(), changed } },
		{ upsert: true }
	);
	return { changed };
}

/**
 * Lets the boss contract that is stored already count, once. `boss_damage`
 * never has a target player, so it stays only where staff took the target out
 * of the rule.
 */
export async function fixPlusBossOnce(): Promise<{
	changed: number;
} | null> {
	if (await markers().findOne({ _id: PLUS_BOSS_ID })) {
		return null;
	}
	const questId = new mongoose.Types.ObjectId(PLUS_BOSS_QUEST_ID);
	const [asksForPlayer, module] = await Promise.all([
		QuestModel.exists({ _id: questId, "filter.target": { $ne: null } }),
		LawModuleModel.findOne({ code: "damage" }, { _id: 1 }).lean(),
	]);
	let changed = 0;
	if (asksForPlayer) {
		const result = await GameQuestDefModel.updateOne(
			{ code: "boss_damage", questId },
			{ $set: { code: "damage", ...(module && { lawModuleId: module._id }) } }
		);
		changed = result.modifiedCount;
	}
	await markers().updateOne(
		{ _id: PLUS_BOSS_ID },
		{ $setOnInsert: { at: new Date(), changed } },
		{ upsert: true }
	);
	return { changed };
}
