// One-off for titantf/titan#727: robots killed, giants killed, damage done and
// credits picked up on the missions of the Tour of Destruction that never
// reached the player's steps. First the steps named missions by their old names
// (#1747), then who had joined on another map played without them.
//
// The saved waves of a player say what they did. A step is set against the
// total of those waves, never added to, and only ever goes up, so this is safe
// to repeat. It goes through the counter a server's points go through, so a
// step that is reached now pays as always. Headshot damage and bomb carriers
// are not in the records, and a won mission (the steps of "Destruction") was
// counted by itself: those are never touched. Run by jobs/pkg-challenges.ts.
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	LawModuleModel,
	mongoose,
	NovusWaveModel,
	UserChallengeModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { filterOf } from "../game/challenges-contracts/law";
import { getCounterPrefixHandler } from "../game/core/registry";
import { siteCtxIn } from "../game/core/site-ctx";
import { missionNow } from "../servers/map-pools/renames";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export const TOUR_REPAIR_ID = "tour-steps-727";

const CATEGORY = "Tour of Destruction";
/** The missions got their new names that day (#1151). */
const SINCE = new Date("2026-12-21T00:00:00Z");
/** A server sends its last points within seconds; a wave this old is counted. */
const SETTLED_MS = 10 * 60_000;

/** What a saved wave knows of a step. */
type Field = "cash" | "damage" | "giantKills" | "kills";

interface Step {
	field: Field;
	goal: number;
	/** The mission of the step by its name now, lower case. */
	mission: string;
}

type Wave = Record<Field, number> & {
	_id: Id;
	playedAt: Date;
	popfile?: string | null;
	time: number;
};

export interface TourRepairReport {
	/** Players with a step below what their waves prove. */
	players: number;
	/** Steps that went up (none on a dry run). */
	raised: number;
	/** Steps that should have gone up and did not. */
	skipped: number;
}

/** Which number of a wave a step counts, or null when none does. */
function fieldOf(code: string, giant: boolean | undefined): Field | null {
	switch (code) {
		case "collect_money":
			return "cash";
		case "damage":
			return "damage";
		case "kill":
			return giant ? "giantKills" : "kills";
		default:
			return null;
	}
}

/** The steps the saved waves can prove, by challenge id. */
async function provableSteps(): Promise<Map<string, Step>> {
	const category = await ChallengeCategoryModel.findOne(
		{ name: CATEGORY },
		{ _id: 1 }
	).lean();
	const sets = category
		? await ChallengeSetModel.find(
				{ categoryId: category._id, enabled: true },
				{ _id: 1 }
			).lean()
		: [];
	const challenges = await ChallengeModel.find(
		{ setId: { $in: sets.map((set) => set._id) } },
		{ filter: 1, lawModuleId: 1, map: 1, parameters: 1, points: 1 }
	).lean();
	const modules = await LawModuleModel.find(
		{ _id: { $in: challenges.map((c) => c.lawModuleId) } },
		{ code: 1 }
	).lean();
	const codes = new Map(modules.map((m) => [String(m._id), m.code]));
	const steps = new Map<string, Step>();
	for (const challenge of challenges) {
		const { maps, target } = filterOf(challenge);
		const [rule, second] = maps?.any ?? [];
		const field = fieldOf(
			codes.get(String(challenge.lawModuleId)) ?? "",
			target?.giant
		);
		if (field && rule?.match === "exact" && !second) {
			steps.set(String(challenge._id), {
				field,
				goal: challenge.points,
				mission: rule.pattern.toLowerCase(),
			});
		}
	}
	return steps;
}

const idsOf = (steps: ReadonlyMap<string, Step>): Id[] =>
	[...steps.keys()].map((id) => new mongoose.Types.ObjectId(id));

/** What the waves begun since the player has the step prove for it. */
export function provenBy(
	waves: readonly Wave[],
	{ field, goal, mission }: Step,
	receivedAt: Date | null | undefined
): number {
	const since = receivedAt?.getTime() ?? 0;
	let total = 0;
	for (const wave of waves) {
		if (
			missionNow(wave.popfile ?? "").toLowerCase() === mission &&
			wave.playedAt.getTime() - wave.time * 1000 >= since
		) {
			total += Math.max(0, wave[field]);
		}
	}
	return Math.min(goal, Math.floor(total));
}

/** A player's open steps that are below what their waves prove. */
async function shortOf(
	userId: Id,
	steps: ReadonlyMap<string, Step>,
	now: Date,
	session?: Session
) {
	const options = session ? { session } : {};
	const rows = await UserChallengeModel.find(
		{
			challengeId: { $in: idsOf(steps) },
			status: "active",
			userId,
		},
		{ challengeId: 1, progress: 1, receivedAt: 1, steamId: 1 },
		options
	).lean();
	const steamId = rows[0]?.steamId;
	const waves = steamId
		? await NovusWaveModel.find(
				{
					afk: { $ne: true },
					invalid: { $in: [null, ""] },
					playedAt: {
						$gte: SINCE,
						$lte: new Date(now.getTime() - SETTLED_MS),
					},
					steamId,
				},
				{
					cash: 1,
					damage: 1,
					giantKills: 1,
					kills: 1,
					playedAt: 1,
					popfile: 1,
					time: 1,
				},
				options
			)
				.sort({ playedAt: 1 })
				.lean<Wave[]>()
		: [];
	const entries = rows.flatMap(({ _id, challengeId, progress, receivedAt }) => {
		const step = steps.get(String(challengeId));
		const due = step ? provenBy(waves, step, receivedAt) : 0;
		const delta = due - Math.floor(progress ?? 0);
		const id = String(_id);
		return delta > 0 ? [{ delta, key: `challenge:${id}`, parts: [id] }] : [];
	});
	return { entries, last: waves.at(-1)?._id };
}

/** Raises one player's steps; how many went up. */
async function raise(
	userId: Id,
	steps: ReadonlyMap<string, Step>,
	now: Date
): Promise<number> {
	const count = getCounterPrefixHandler("challenge");
	if (!count) {
		throw new Error("The game domains are not loaded");
	}
	return await withTransaction(async (session) => {
		// Read again: points may have come in since.
		const { entries, last } = await shortOf(userId, steps, now, session);
		if (!last || entries.length === 0) {
			return 0;
		}
		const ctx = await siteCtxIn(
			{
				ledgerRef: { id: last, type: "NovusWave" },
				now,
				type: "site.challenges.tourRepair",
				userId,
			},
			session
		);
		if (!ctx) {
			return 0;
		}
		const done = await count(ctx, entries, {
			from: now,
			to: now,
			verified: true,
		});
		return entries.length - (done?.ignored?.length ?? 0);
	});
}

/** Counts what is missing, or with `apply` puts it right. */
export async function repairTourSteps({
	apply,
	now = new Date(),
	signal,
}: {
	apply: boolean;
	now?: Date;
	signal?: AbortSignal;
}): Promise<TourRepairReport> {
	const report: TourRepairReport = { players: 0, raised: 0, skipped: 0 };
	const steps = await provableSteps();
	if (steps.size === 0) {
		return report;
	}
	const openRows = {
		challengeId: { $in: idsOf(steps) },
		status: "active" as const,
	};
	const played = await NovusWaveModel.distinct("steamId", {
		playedAt: { $gte: SINCE },
		steamId: { $in: await UserChallengeModel.distinct("steamId", openRows) },
	});
	const users = await UserChallengeModel.distinct("userId", {
		...openRows,
		steamId: { $in: played },
	});
	for (const userId of users) {
		signal?.throwIfAborted();
		// biome-ignore lint/performance/noAwaitInLoops: a one-off, one player at a time
		const { entries } = await shortOf(userId, steps, now);
		if (entries.length === 0) {
			continue;
		}
		report.players += 1;
		if (apply) {
			const raised = await raise(userId, steps, now);
			report.raised += raised;
			report.skipped += Math.max(0, entries.length - raised);
		}
	}
	return report;
}

const markers = () =>
	mongoose.connection.collection<{ _id: string; at: Date }>("data_migrations");

/**
 * Puts the steps right until `last` finds nothing to raise: that writes a
 * marker, and every call after it is a single read (null). It is not `last`
 * during a deploy: a server on its way out may still hold the old list.
 */
export async function repairTourStepsOnce({
	last,
	now = new Date(),
	signal,
}: {
	last: boolean;
	now?: Date;
	signal?: AbortSignal;
}): Promise<TourRepairReport | null> {
	if (await markers().findOne({ _id: TOUR_REPAIR_ID })) {
		return null;
	}
	const report = await repairTourSteps({ apply: true, now, signal });
	if (last && report.raised === 0) {
		await markers()
			.insertOne({ _id: TOUR_REPAIR_ID, at: now })
			.catch((error: unknown) => {
				if (!isDuplicateKeyError(error)) {
					throw error;
				}
			});
	}
	return report;
}
