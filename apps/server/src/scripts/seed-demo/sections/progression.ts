// Quests, contracts, battle pass campaigns (+ rewards), dailies, challenge
// sets/challenges (factory API), community challenges. Player progress that
// only the game servers write (quest/battle pass/community progress) goes
// through the models.
import {
	BattlepassProgressModel,
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeSetModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	LawModuleModel,
	PlayerQuestModel,
	QuestModel,
	StoreItemModel,
} from "@hype/db";

import { daysAgo, daysFromNow, rng, type Seeder } from "../context";
import { demoBanner } from "../data";

/** Daily contracts: words, objective (code of LAW_MODULES), goal, hard. */
const QUESTS: [string, string, number, boolean][] = [
	["Get 25 kills", "kill", 25, false],
	["Get 100 kills", "kill", 100, true],
	["Deal damage", "damage", 5000, false],
	["Deal a lot of damage", "damage", 25_000, true],
	["Heal your teammates", "heal", 5000, false],
	["Heal your team all day", "heal", 25_000, true],
];

const CONTRACTS: [string, string, number][] = [
	["Tank Hunter", "Destroy tanks before they reach the hatch.", 60],
	["Medic Marathon", "Heal 50,000 HP in one session.", 40],
	["Headhunter", "Get 25 headshots on giant robots.", 30],
	["Engineer's Pride", "Keep a level 3 sentry alive for a full wave.", 50],
];

/**
 * Task templates per contract (PUT /progression/admin/contracts/:id/tasks):
 * [description, LAW module code, goal, legacy law_parameters]. Restock skips
 * contracts without tasks (legacy dailyjobs.php), so every contract has some.
 */
const CONTRACT_TASKS: Record<string, [string, string, number, string][]> = {
	"Engineer's Pride": [
		["Complete 3 waves", "waves", 3, ""],
		["Finish a wave without dying", "no_deaths", 1, ""],
	],
	Headhunter: [["Kill 25 giant robots", "kills", 25, "robot!ENEMY"]],
	"Medic Marathon": [
		["Complete 5 waves", "waves", 5, ""],
		["Kill 100 robots while alive", "kills", 100, "robot!ENEMY,alive"],
	],
	"Tank Hunter": [
		["Deal 20,000 damage to tanks", "tank_damage", 20_000, ""],
		["Kill 50 robots", "kills", 50, "robot!ENEMY"],
	],
};

const CHALLENGE_CATEGORIES: [string, string, number | null][] = [
	["Seasonal", "Limited-time goals for the current season.", null],
	["Mann vs Machine", "Prove yourself against the robot army.", null],
	// COMMUNITY_EVENT_CATEGORY_LEGACY_ID: the group non-root staff publish to.
	["Community Events", "Event packs run by the staff team.", 11],
];

const LAW_MODULES = [
	["kills", "Kill N robots", ""],
	["tank_damage", "Deal N damage to tanks", ""],
	["waves", "Complete N waves", ""],
	["no_deaths", "Finish a wave without dying", "hardcore"],
	// Codes the player contract designer allows (PLAYER_CONTRACT_LAW), so the
	// demo designer has objectives to offer.
	["kill", "Kill players", ""],
	["damage", "Deal damage", ""],
	["heal", "Heal teammates", ""],
	["damage_tank", "Deal damage to tanks", ""],
];

export async function seedProgression(s: Seeder): Promise<void> {
	const r = rng("progression");
	const admin = s.user("u01");
	const items = await StoreItemModel.find({ price: { $gt: 0 } })
		.sort({ price: 1 })
		.limit(40)
		.lean();
	const itemAt = (i: number) => String(items[i % items.length]?._id ?? "");
	// Challenge rewards are limited to REWARD_ITEM_TYPES (no trails/chests).
	const rewardItems = items.filter(
		(x) =>
			[
				"Consumable",
				"Passive",
				"Miscellaneous",
				"Battle Call",
				"Death Cry",
				"Medic Cry",
				"REM",
			].includes(String(x.type)) && !x.function
	);
	const rewardAt = (i: number) =>
		String(rewardItems[i % Math.max(1, rewardItems.length)]?._id ?? itemAt(i));

	// LAW modules (no admin API; written by the game package in production).
	for (const [code, description, special] of LAW_MODULES) {
		await LawModuleModel.updateOne(
			{ code },
			{ $set: { description, special } },
			{ upsert: true }
		);
	}

	// Quests + contracts (admin console).
	for (const [description, code, goal, hard] of QUESTS) {
		await s.attempt(admin, "POST", "/progression/admin/quests", {
			description,
			enabled: true,
			endsAt: null,
			frequency: "normal",
			goal,
			hard,
			pay: null,
			startsAt: null,
			task: { code },
		});
	}
	const lawModules = await LawModuleModel.find({}, { code: 1 }).lean();
	const moduleId = (code: string) =>
		String(lawModules.find((m) => m.code === code)?._id ?? "");
	for (const [i, [name, description, chance]] of CONTRACTS.entries()) {
		const contract = await s.attempt<{ _id: string }>(
			admin,
			"POST",
			"/progression/admin/contracts",
			{
				chance,
				description,
				enabled: true,
				expireSeconds: 3 * 86_400,
				maxQuantity: 5,
				name,
			}
		);
		if (!contract) {
			continue;
		}
		const id = String(contract._id);
		await s.attempt(admin, "PUT", `/progression/admin/contracts/${id}/tasks`, {
			tasks: (CONTRACT_TASKS[name] ?? []).map(
				([taskDescription, code, goal, parameters]) => ({
					description: taskDescription,
					goal,
					lawModuleId: moduleId(code),
					parameters,
				})
			),
		});
		await s.attempt(
			admin,
			"PUT",
			`/progression/admin/contracts/${id}/rewards`,
			{ rewards: [{ itemId: rewardAt(i), quantity: 1 + (i % 2) }] }
		);
	}
	await s.attempt(admin, "POST", "/progression/admin/contracts/restock", {
		onlyEmpty: false,
		reason: "Demo seed restock",
	});

	// Quest progress (written by the game plugin).
	const quests = await QuestModel.find({}).lean();
	for (const [i, u] of s.players.slice(0, 20).entries()) {
		for (const quest of quests.slice(i % 3, (i % 3) + 2)) {
			await PlayerQuestModel.updateOne(
				{ questId: quest._id, steamId: u.steamId },
				{
					$set: {
						progress: r.int(0, (quest as { points?: number }).points ?? 10),
						status: i % 5 === 0 ? 1 : 0,
						userId: u.id,
					},
				},
				{ upsert: true }
			);
		}
	}

	// Battle pass campaigns: one live, one ended, one upcoming.
	const campaigns: [string, string, number, number][] = [
		["Harvest Moon Pass", "harvest-moon", -20, 40],
		["Scream Fortress Pass", "scream-fortress", -120, -30],
		["Winter Wonderland Pass", "winter-wonderland", 30, 120],
	];
	for (const [i, [name, slug, start, end]] of campaigns.entries()) {
		await s.attempt(admin, "POST", "/progression/admin/campaigns", {
			banner: `/demo/${demoBanner(i + 1)}`,
			// Off until it has its rewards, below.
			enabled: false,
			endsAt: daysFromNow(end).toISOString(),
			name,
			slug,
			startsAt: daysFromNow(start).toISOString(),
		});
		const campaign = await CampaignModel.findOne({ slug }).lean();
		if (!campaign) {
			continue;
		}
		const rewardsPath = `/progression/admin/campaigns/${campaign._id}/rewards`;
		const opened = await s.attempt<{ version: string }>(
			admin,
			"GET",
			rewardsPath
		);
		await s.attempt(admin, "PUT", rewardsPath, {
			rewards: Array.from({ length: 12 }, (_, level) => ({
				itemId: itemAt(level + i),
				level: (level + 1) * 5,
			})),
			version: opened?.version,
		});
		await s.attempt(
			admin,
			"PATCH",
			`/progression/admin/campaigns/${campaign._id}`,
			{ enabled: true }
		);
		if (end > 0 && start < 0) {
			for (const [n, u] of s.players.entries()) {
				await BattlepassProgressModel.updateOne(
					{ campaignId: campaign._id, userId: u.id },
					{
						$set: {
							level: (n * 7) % 61,
							steamId: u.steamId,
							swords: n % 11,
						},
					},
					{ upsert: true }
				);
			}
		}
	}

	// Dailies: a few players claim what they can today.
	const dailies = await s.call<{
		items?: { key?: string; task?: string; id?: string }[];
		tasks?: { key?: string; task?: string; id?: string }[];
	}>(s.user("u06"), "GET", "/progression/dailies");
	const tasks = (dailies.items ?? dailies.tasks ?? [])
		.map((t) => t.key ?? t.task ?? t.id)
		// Not the Steam group's: it asks Steam, and these accounts are made up.
		.filter((t): t is string => Boolean(t) && t !== "steamGroup");
	for (const u of s.players.slice(0, 10)) {
		for (const task of tasks) {
			await s.request(u, "POST", `/progression/dailies/${task}/claim`);
		}
	}

	// Challenges: categories + law modules (no admin API), sets/challenges via the factory.
	for (const [name, description, legacyId] of CHALLENGE_CATEGORIES) {
		await ChallengeCategoryModel.updateOne(
			{ name },
			{
				$set: { description, enabled: true, ...(legacyId ? { legacyId } : {}) },
			},
			{ upsert: true }
		);
	}
	const categories = await ChallengeCategoryModel.find({}).lean();
	const modules = await LawModuleModel.find({}).lean();
	const sets: [string, number, string | null, number][] = [
		["Robot Wrecker", 0, null, 0],
		["Tank Buster Elite", 2, "TANKS2026", 1],
		["Harvest Moon Trials", 0, null, 0],
		["Community Gauntlet", 2, null, 0],
	];
	for (const [i, [name, catIndex, code]] of sets.entries()) {
		const categoryId = String(categories[catIndex]?._id ?? "");
		// Root curates every group; admins publish event packs (with a code).
		await s.attempt(
			code ? admin : s.user("root"),
			"POST",
			"/challenges/factory/sets",
			{
				categoryId,
				code: code ?? undefined,
				description: `Complete every goal in ${name} to earn the set reward.`,
				expiresAt: daysFromNow(30 + i * 10).toISOString(),
				name,
				rewardRequirement: -1,
				rewards: [{ itemId: rewardAt(i + 5), quantity: 1 }],
				uses: code ? 100 : 0,
			}
		);
		const set = await ChallengeSetModel.findOne({ name }).lean();
		if (!set) {
			continue;
		}
		if (!code) {
			// Root-made sets start disabled until published.
			await s.attempt(
				s.user("root"),
				"PATCH",
				`/challenges/factory/sets/${set._id}`,
				{
					enabled: true,
				}
			);
		}
		for (let n = 0; n < 3; n += 1) {
			const mod = modules[(i + n) % modules.length];
			await s.attempt(
				code ? admin : s.user("root"),
				"POST",
				"/challenges/factory/challenges",
				{
					description: "Any MvM server counts.",
					lawModuleId: String(mod?._id ?? ""),
					map: n === 2 ? "mvm_coaltown" : "",
					name: `${name} ${["I", "II", "III"][n]}`,
					parameters: String((n + 1) * 50),
					points: (n + 1) * 100,
					rewards: [{ itemId: rewardAt(i + n), quantity: 1 }],
					setId: String(set._id),
				}
			);
		}
	}
	// Event packs (with a code) are unlocked by redeeming the code instead.
	const allSets = (await ChallengeSetModel.find({}).lean()).filter(
		(set) => !(set as { code?: string }).code
	);
	for (const [i, u] of s.players.slice(0, 12).entries()) {
		const set = allSets[i % Math.max(1, allSets.length)];
		if (set) {
			await s.attempt(u, "POST", `/challenges/sets/${set._id}/accept`);
		}
	}
	await s.attempt(s.user("u10"), "POST", "/challenges/redeem", {
		code: "TANKS2026",
	});

	// Community challenges: a pool, an active week (refresh job) and a finished one.
	for (const [name, points] of [
		["Destroy 1,000 tanks", 1000],
		["Complete 500 Expert missions", 500],
		["Earn 10M credits from robots", 10_000_000],
	] as const) {
		await CommunityChallengeModel.updateOne(
			{ name },
			{ $set: { disabled: false, points } },
			{ upsert: true }
		);
	}
	const pool = await CommunityChallengeModel.find({}).lean();
	if (pool[1]) {
		await CommunityChallengeWeekModel.updateOne(
			{ week: 1 },
			{
				$set: {
					challengeId: pool[1]._id,
					completedAt: daysAgo(9),
					expiresAt: daysAgo(7),
					goal: 500,
					progress: 500,
					startedAt: daysAgo(14),
					status: "completed",
				},
			},
			{ upsert: true }
		);
	}
	await s.runJob("community-challenge-refresh");
	await CommunityChallengeWeekModel.updateMany(
		{ status: "active" },
		{ $set: { progress: 412 } }
	);
}
