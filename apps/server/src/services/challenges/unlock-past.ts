// One-time data step (titantf/titan#751, part 1): every past challenge pack
// can be played again, with its rewards.
// - Enabled packs that expired (Death-a-Thon 2019, Christmas Wonderland,
//   Goodbye 2020, the old weekly packs...) never end any more. Packs tied to
//   a battle pass stay as they are.
// - The weekly packs ("Week 1" to "Week 10", dated one a week up to
//   15 Feb 2027 in #644) are all live now and never end. They are dated a
//   minute apart, Week 1 the newest, so the game's 60 (game-fit.ts first,
//   then rules.ts `gamePriority`) takes them in week order and keeps the
//   packs made since (Slender Fortress, Ghost Town) above them.
// - Challenges of those packs without a date of their own (an import gap:
//   the game skips them, #644 dated them the same way) get the pack's date;
//   weekly challenges dated later than now get it too.
// Disabled packs are left off: #644 turned 16 off because their maps are not
// on our servers. Event sets keep their code (they start once it is
// redeemed). A marker in `data_migrations` (with the packs' old dates, for an
// undo) makes a re-run a no-op; the `challenges-unlock-past-packs` job runs
// it at each deploy (jobs/pkg-challenges.ts).
import {
	CampaignModel,
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

export const UNLOCK_PAST_MIGRATION_ID = "challenges-unlock-past-packs";

const MINUTE_MS = 60_000;
/** "Week 1" to "Week 10" (not "Week 1 - Yiresa", which #644 turned off). */
const WEEKLY = /^week\s*(\d+)$/i;
const BATTLE_PASS = /battle\s*pass/i;

/** A pack as it was before the step. */
export interface PackBefore {
	expiresAt: Date | null;
	id: string;
	name: string;
	unlockAt: Date | null;
}

interface Marker {
	_id: string;
	at: Date;
	/** Expired packs tied to a battle pass, left locked. */
	keptLocked: string[];
	/** Expired packs that never end now. */
	unexpired: PackBefore[];
	/** Weekly packs made live. */
	weekly: PackBefore[];
}

export interface UnlockResult {
	challengesDated: number;
	keptLocked: string[];
	unexpired: string[];
	weekly: string[];
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

/** Week number of a weekly pack's name, or null. */
export const weekNumber = (name: string): number | null => {
	const match = WEEKLY.exec(name.trim());
	return match ? Number(match[1]) : null;
};

/**
 * A pack tied to a battle pass: its name or its group names a battle pass,
 * or one of the battle pass campaigns (Killing Camp, Tour of Destruction).
 */
export function isBattlePassPack(
	setName: string,
	categoryName: string,
	campaignNames: readonly string[]
): boolean {
	const text = `${setName} ${categoryName}`.toLowerCase();
	return (
		BATTLE_PASS.test(text) ||
		campaignNames.some(
			(c) => c.trim().length > 2 && text.includes(c.trim().toLowerCase())
		)
	);
}

/**
 * The new start of each weekly pack: a minute apart below the earliest start
 * among them (or now), Week 1 the newest.
 */
export function weeklyDates(
	packs: readonly { id: string; name: string; unlockAt: Date | null }[],
	now: Date
): Map<string, Date> {
	const starts = packs
		.map((p) => p.unlockAt?.getTime() ?? Number.NaN)
		.filter((t) => Number.isFinite(t) && t <= now.getTime());
	const base = Math.min(now.getTime(), ...starts);
	const out = new Map<string, Date>();
	for (const pack of packs) {
		const week = weekNumber(pack.name);
		if (week !== null) {
			out.set(pack.id, new Date(base - week * MINUTE_MS));
		}
	}
	return out;
}

type Id = mongoose.Types.ObjectId;
type SetWrite = Parameters<typeof ChallengeSetModel.bulkWrite>[0][number];
type ChallengeWrite = Parameters<typeof ChallengeModel.bulkWrite>[0][number];

/** An enabled pack, as the step reads it. */
export interface PackRow {
	_id: Id;
	categoryId: Id;
	expiresAt?: Date | null;
	name: string;
	unlockAt?: Date | null;
}

export interface UnlockPlan {
	challengeWrites: ChallengeWrite[];
	keptLocked: PackRow[];
	setWrites: SetWrite[];
	unexpired: PackRow[];
	weekly: PackRow[];
}

const before = (s: PackRow): PackBefore => ({
	expiresAt: s.expiresAt ?? null,
	id: String(s._id),
	name: s.name,
	unlockAt: s.unlockAt ?? null,
});

/** Undated challenges of a pack (or dated after `later`) get `unlockAt`. */
const dateChallenges = (
	setId: Id,
	unlockAt: Date,
	later?: Date
): ChallengeWrite => ({
	updateMany: {
		filter: {
			$or: [
				{ unlockAt: null },
				...(later ? [{ unlockAt: { $gt: later } }] : []),
			],
			setId,
		},
		update: { $set: { unlockAt } },
	},
});

/** What the step changes, from the enabled packs. Pure. */
export function planUnlock(
	sets: readonly PackRow[],
	categoryName: ReadonlyMap<string, string>,
	campaignNames: readonly string[],
	now: Date
): UnlockPlan {
	const weekly = sets.filter((s) => weekNumber(s.name) !== null);
	const dates = weeklyDates(weekly.map(before), now);
	const expired = sets.filter(
		(s) =>
			weekNumber(s.name) === null &&
			s.expiresAt instanceof Date &&
			s.expiresAt.getTime() <= now.getTime()
	);
	const tied = (s: PackRow) =>
		isBattlePassPack(
			s.name,
			categoryName.get(String(s.categoryId)) ?? "",
			campaignNames
		);
	const plan: UnlockPlan = {
		challengeWrites: [],
		keptLocked: expired.filter(tied),
		setWrites: [],
		unexpired: expired.filter((s) => !tied(s)),
		weekly,
	};
	for (const pack of weekly) {
		const unlockAt = dates.get(String(pack._id)) as Date;
		plan.setWrites.push({
			updateOne: {
				filter: { _id: pack._id },
				update: { $set: { expiresAt: null, unlockAt } },
			},
		});
		plan.challengeWrites.push(dateChallenges(pack._id, unlockAt, now));
	}
	for (const pack of plan.unexpired) {
		plan.setWrites.push({
			updateOne: {
				filter: { _id: pack._id },
				update: { $set: { expiresAt: null } },
			},
		});
		if (pack.unlockAt instanceof Date) {
			plan.challengeWrites.push(dateChallenges(pack._id, pack.unlockAt));
		}
	}
	return plan;
}

/** Read, plan and write in one transaction; null when the marker exists. */
async function runOnce(
	now: Date,
	session: mongoose.ClientSession
): Promise<UnlockResult | null> {
	const ran = await markers().findOne(
		{ _id: UNLOCK_PAST_MIGRATION_ID },
		{ session }
	);
	if (ran) {
		return null;
	}
	const [sets, categories, campaigns] = await Promise.all([
		ChallengeSetModel.find(
			// The campaign of an event stays ended (#1495).
			{ enabled: true, eventId: null },
			{ categoryId: 1, expiresAt: 1, name: 1, unlockAt: 1 },
			{ session }
		).lean(),
		ChallengeCategoryModel.find({}, { name: 1 }, { session }).lean(),
		CampaignModel.find({}, { name: 1 }, { session }).lean(),
	]);
	const plan = planUnlock(
		sets,
		new Map(categories.map((c) => [String(c._id), c.name ?? ""])),
		campaigns.map((c) => c.name ?? ""),
		now
	);
	if (plan.setWrites.length > 0) {
		await ChallengeSetModel.bulkWrite(plan.setWrites, { session });
	}
	const dated =
		plan.challengeWrites.length > 0
			? await ChallengeModel.bulkWrite(plan.challengeWrites, { session })
			: null;
	const names = (list: PackRow[]) => list.map((s) => s.name);
	await markers().insertOne(
		{
			_id: UNLOCK_PAST_MIGRATION_ID,
			at: now,
			keptLocked: names(plan.keptLocked),
			unexpired: plan.unexpired.map(before),
			weekly: plan.weekly.map(before),
		},
		{ session }
	);
	return {
		challengesDated: dated?.modifiedCount ?? 0,
		keptLocked: names(plan.keptLocked),
		unexpired: names(plan.unexpired),
		weekly: names(plan.weekly),
	};
}

/** Set once this process saw the marker, so the job stops asking. */
let done = false;

/** Run the step once; null when it ran before (here or on another replica). */
export async function unlockPastPacksOnce(
	now = new Date()
): Promise<UnlockResult | null> {
	if (done) {
		return null;
	}
	try {
		const result = await withTransaction((session) => runOnce(now, session));
		done = true;
		return result;
	} catch (error) {
		// Another replica wrote the marker first.
		if (isDuplicateKeyError(error)) {
			done = true;
			return null;
		}
		throw error;
	}
}

/** Tests: forget that this process saw the marker. */
export function resetUnlockPastPacksMemo() {
	done = false;
}
