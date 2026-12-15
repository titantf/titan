// Seasonal challenge packs the server keeps in place: the Smissmas pack goes
// live with the Christmas season and pays a year of Titan Plus once every
// challenge in it is done (the set bonus: game/challenges-contracts). The
// `challenges-ensure-season-pack` job creates it once; after that staff own
// it (edits in the Challenge Factory stay).
import { CHRISTMAS_2026 } from "@hype/contracts/flair-catalog";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

export interface SeasonChallenge {
	description: string;
	/** Titan Law module code (law_modules.code). */
	module: string;
	name: string;
	/** The goal, in the module's unit. */
	points: number;
}

export interface SeasonPack {
	/** Category by name; made (enabled) when missing. */
	category: string;
	challenges: SeasonChallenge[];
	description: string;
	expiresAt: Date;
	key: string;
	name: string;
	plusMonths: number;
	unlockAt: Date;
}

/**
 * Smissmas 2026: five challenges for the whole season, on any Titan server
 * and against any enemy (most servers run MvM). All five pay a year of
 * Titan Plus.
 */
export const SMISSMAS_2026: SeasonPack = {
	category: "Winter Brawl",
	challenges: [
		{
			description: "Get 1,500 kills on Titan servers.",
			module: "kill",
			name: "Naughty List",
			points: 1500,
		},
		{
			description: "Heal 25,000 health for your team.",
			module: "heal",
			name: "Warm Hearts",
			points: 25_000,
		},
		{
			description: "Play 20 hours on Titan servers.",
			module: "play_time",
			name: "Home for the Holidays",
			points: 1200,
		},
		{
			description: "Win 50 rounds.",
			module: "win_round",
			name: "Gift Wrapped",
			points: 50,
		},
		{
			description: "Get 300 assists.",
			module: "assist",
			name: "Santa's Little Helper",
			points: 300,
		},
	],
	description:
		"Finish all five challenges before the Smissmas season ends to get 1 year of Titan+.",
	expiresAt: new Date(CHRISTMAS_2026.until),
	key: "smissmas-2026",
	name: "Smissmas 2026",
	plusMonths: 12,
	unlockAt: new Date(CHRISTMAS_2026.from),
};

export type EnsurePackResult =
	| { created: true; key: string; setId: string }
	| {
			created: false;
			key: string;
			reason: "exists" | "ended" | "missing-modules";
			missing?: string[];
	  };

async function categoryId(name: string) {
	const found = await ChallengeCategoryModel.findOne(
		{ name },
		{ _id: 1 }
	).lean();
	if (found) {
		return found._id;
	}
	const [made] = await ChallengeCategoryModel.create([{ enabled: true, name }]);
	if (!made) {
		throw new Error(`could not make the challenge category ${name}`);
	}
	return made._id;
}

/**
 * Make the pack when it is missing and its season has not ended. The set
 * and its challenges go in one transaction, so a player never sees half a
 * pack; the unique `seasonKey` makes a second run a no-op.
 */
export async function ensureSeasonPack(
	pack: SeasonPack = SMISSMAS_2026,
	now = new Date()
): Promise<EnsurePackResult> {
	if (await ChallengeSetModel.exists({ seasonKey: pack.key })) {
		return { created: false, key: pack.key, reason: "exists" };
	}
	if (now.getTime() >= pack.expiresAt.getTime()) {
		return { created: false, key: pack.key, reason: "ended" };
	}
	const codes = [...new Set(pack.challenges.map((c) => c.module))];
	const modules = await LawModuleModel.find(
		{ code: { $in: codes } },
		{ code: 1 }
	).lean();
	const moduleIds = new Map(modules.map((m) => [m.code, m._id]));
	const missing = codes.filter((code) => !moduleIds.has(code));
	if (missing.length > 0) {
		return {
			created: false,
			key: pack.key,
			missing,
			reason: "missing-modules",
		};
	}
	const category = await categoryId(pack.category);
	const unlockAt =
		pack.unlockAt.getTime() > now.getTime() ? pack.unlockAt : now;
	try {
		const setId = await withTransaction(async (session) => {
			const [set] = await ChallengeSetModel.create(
				[
					{
						authorId: null,
						categoryId: category,
						description: pack.description,
						enabled: true,
						expiresAt: pack.expiresAt,
						name: pack.name,
						plusMonths: pack.plusMonths,
						publishedAt: now,
						rewardRequirement: 0,
						seasonKey: pack.key,
						unlockAt,
					},
				],
				{ session }
			);
			if (!set) {
				throw new Error("insert failed");
			}
			await ChallengeModel.insertMany(
				pack.challenges.map((c) => ({
					authorId: null,
					description: c.description,
					lawModuleId: moduleIds.get(c.module),
					name: c.name,
					points: c.points,
					publishedAt: now,
					setId: set._id,
					unlockAt,
				})),
				{ session }
			);
			return String(set._id);
		});
		return { created: true, key: pack.key, setId };
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return { created: false, key: pack.key, reason: "exists" };
		}
		throw error;
	}
}
