// Pays Mileage (#326) for the play time that is stored: the daily buckets of
// `GamePlaytimeDay`, kept for 40 days. Nothing runs while a player plays. The
// job (jobs/mileage.ts) and the player's own page both come here, as often as
// they like: a day, or the anniversary of a year, has one key in the ledger,
// and the balance and its entries are one transaction.
import {
	MILEAGE,
	type MileageDue,
	mileageDay,
	mileageDayPlus,
	mileageDue,
} from "@hype/contracts/mileage";
import {
	GamePlaytimeDayModel,
	MileageBalanceModel,
	MileageEntryModel,
	type mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { bannedAmong } from "../core/bans";
import { oldestJoinDate } from "../core/join-date";
import { rosterJoinDate, rosterJoinDates } from "../flair/legacy";

export interface MileagePlayer {
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

/** Days a bucket is kept, so the oldest that can still be paid. */
const STORED_DAYS = 40;

/** The stored days that can be paid now, or null before the first one. */
function payableDays(now: Date): { $gte: string; $lte: string } | null {
	const today = mileageDay(now);
	const stored = mileageDayPlus(today, 1 - STORED_DAYS);
	const from = stored > MILEAGE.startDay ? stored : MILEAGE.startDay;
	return today < from ? null : { $gte: from, $lte: today };
}

interface Bucket {
	afk?: number;
	blu?: number;
	day: string;
	red?: number;
	total?: number;
}

/**
 * The player's oldest known join date, or null when none is stored. The oldest
 * accounts have none of their own: the Titan 2 roster knows them, as it does
 * for the years on their medals.
 */
export async function joinedOf({
	steamId,
	userId,
}: MileagePlayer): Promise<Date | null> {
	const [profile, user, veteran] = await Promise.all([
		ProfileModel.findOne({ userId }, { joinedAt: 1 }).lean<{
			joinedAt?: Date;
		}>(),
		UserModel.findById(userId, { createdAt: 1 }).lean<{ createdAt?: Date }>(),
		rosterJoinDate(steamId),
	]);
	return oldestJoinDate(profile?.joinedAt, user?.createdAt, veteran);
}

/** Those of `due` that the ledger does not have. */
async function unpaid(
	userId: MileagePlayer["userId"],
	due: readonly MileageDue[],
	session?: mongoose.ClientSession
): Promise<MileageDue[]> {
	const rows = await MileageEntryModel.find(
		{ key: { $in: due.map((d) => d.key) }, userId },
		{ key: 1 },
		{ session }
	).lean<{ key: string }[]>();
	const paid = new Set(rows.map((row) => row.key));
	return due.filter((d) => !paid.has(d.key));
}

const pay = (
	{ steamId, userId }: MileagePlayer,
	due: readonly MileageDue[]
): Promise<number> =>
	withTransaction(async (session) => {
		const open = await unpaid(userId, due, session);
		const sum = open.reduce((points, d) => points + d.points, 0);
		if (sum === 0) {
			return 0;
		}
		// Every payment writes this document, so of two at once the second one
		// starts over and finds the entries of the first.
		const after = await MileageBalanceModel.findOneAndUpdate(
			{ userId },
			{ $inc: { balance: sum, earned: sum }, $setOnInsert: { steamId } },
			{ returnDocument: "after", session, upsert: true }
		).lean<{ balance: number }>();
		let balanceAfter = (after?.balance ?? sum) - sum;
		await MileageEntryModel.insertMany(
			open.map(({ day, key, kind, points, years }) => {
				balanceAfter += points;
				return {
					balanceAfter,
					day,
					delta: points,
					key,
					kind,
					steamId,
					userId,
					years,
				};
			}),
			{ session }
		);
		return sum;
	});

/**
 * Pay what the player's stored days earn and the ledger does not have yet.
 * Returns the points added. A banned player gets nothing while the ban runs.
 */
export async function settleMileage(
	player: MileagePlayer,
	now = new Date()
): Promise<number> {
	const payable = payableDays(now);
	if (!payable) {
		return 0;
	}
	const [days, joined] = await Promise.all([
		GamePlaytimeDayModel.find(
			{ day: payable, steamId: player.steamId },
			{ afk: 1, blu: 1, day: 1, red: 1, total: 1 }
		).lean<Bucket[]>(),
		joinedOf(player),
	]);
	const due = mileageDue(days, joined);
	const open = due.length > 0 ? await unpaid(player.userId, due) : [];
	if (open.length === 0) {
		return 0;
	}
	const [banned] = await bannedAmong([player], now);
	if (banned) {
		return 0;
	}
	try {
		return await pay(player, open);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		// Two first payments at once: the other one made the balance.
		return await pay(player, open);
	}
}

/** Days the job looks back, so a missed run pays later. */
const SWEEP_DAYS = 3;
/** Players whose accounts, stored days and payments are read at once. */
const PAGE = 100;

/** A player of the sweep, with the join date their profile holds. */
interface SweptPlayer extends MileagePlayer {
	joinedAt?: Date;
}

/**
 * Those of a page who have something the ledger does not have yet, from four
 * reads for all of them. Most players of a run have nothing: one by one, their
 * accounts were five reads each, every hour. It only says whom to settle:
 * `settleMileage` reads and checks everything again before it pays.
 */
async function withOpenMileage(
	players: readonly SweptPlayer[],
	now: Date
): Promise<SweptPlayer[]> {
	const payable = payableDays(now);
	if (!payable || players.length === 0) {
		return [];
	}
	const steamIds = players.map((player) => player.steamId);
	const userIds = players.map((player) => player.userId);
	const [buckets, users, veterans] = await Promise.all([
		GamePlaytimeDayModel.find(
			{ day: payable, steamId: { $in: steamIds } },
			{ _id: 0, afk: 1, blu: 1, day: 1, red: 1, steamId: 1, total: 1 }
		).lean<(Bucket & { steamId: string })[]>(),
		UserModel.find({ _id: { $in: userIds } }, { createdAt: 1 }).lean<
			{ _id: MileagePlayer["userId"]; createdAt?: Date }[]
		>(),
		rosterJoinDates(steamIds),
	]);
	const days = Map.groupBy(buckets, (bucket) => bucket.steamId);
	const created = new Map(
		users.map((user) => [String(user._id), user.createdAt])
	);
	const due = players.map((player) => ({
		keys: mileageDue(
			days.get(player.steamId) ?? [],
			oldestJoinDate(
				player.joinedAt,
				created.get(String(player.userId)),
				veterans.get(player.steamId)
			)
		).map((d) => d.key),
		player,
	}));
	const keys = [...new Set(due.flatMap((row) => row.keys))];
	if (keys.length === 0) {
		return [];
	}
	const entries = await MileageEntryModel.find(
		{ key: { $in: keys }, userId: { $in: userIds } },
		{ _id: 0, key: 1, userId: 1 }
	).lean<{ key: string; userId: MileagePlayer["userId"] }[]>();
	const paid = new Set(entries.map((row) => `${row.userId} ${row.key}`));
	return due
		.filter((row) =>
			row.keys.some((key) => !paid.has(`${row.player.userId} ${key}`))
		)
		.map((row) => row.player);
}

export interface MileageSweep {
	failed: number;
	/** Players who got points. */
	paid: number;
	points: number;
}

/** Everyone who played in the last days. */
export async function settlePlayedDays(
	now: Date,
	signal?: AbortSignal
): Promise<MileageSweep> {
	const report: MileageSweep = { failed: 0, paid: 0, points: 0 };
	const today = mileageDay(now);
	const days = Array.from({ length: SWEEP_DAYS }, (_, i) =>
		mileageDayPlus(today, -i)
	).filter((day) => day >= MILEAGE.startDay);
	if (days.length === 0) {
		return report;
	}
	const steamIds: string[] = await GamePlaytimeDayModel.distinct("steamId", {
		day: { $in: days },
	});
	for (let i = 0; i < steamIds.length && !signal?.aborted; i += PAGE) {
		// biome-ignore lint/performance/noAwaitInLoops: page after page
		const players = await ProfileModel.find(
			{
				steamId: { $in: steamIds.slice(i, i + PAGE) },
				userId: { $exists: true },
			},
			{ _id: 0, joinedAt: 1, steamId: 1, userId: 1 }
		).lean<SweptPlayer[]>();
		// A page whose reads fail is settled one by one, so nobody waits for it.
		const open = await withOpenMileage(players, now).catch(() => players);
		for (const player of open) {
			if (signal?.aborted) {
				break;
			}
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one short transaction per player, so one failure stops nobody else
				const points = await settleMileage(player, now);
				report.paid += points > 0 ? 1 : 0;
				report.points += points;
			} catch {
				report.failed += 1;
			}
		}
	}
	return report;
}
