// Who wants to play what now (titantf/titan#2202), read from where it is
// saved: who pressed the button (#1922), who waits in the server queue (#510)
// or for "Challenge now" (#1894), and the members of parties that picked it.
import {
	ChallengeNowModel,
	mongoose,
	ServerInterestModel,
	ServerQueueModel,
} from "@hype/db";

import { partySigns } from "../party/open";
import { QUEUE_FRESH_MS } from "../queue/rules";
import { groupWants, type Sign, type Want } from "./wants-rules";

/** The newest are read first: more than this many never happen in practice. */
const ROWS_MAX = 2000;

interface Row {
	at: Date;
	steamId: string;
	target?: string | null;
	userId: mongoose.Types.ObjectId;
}

const signsOf = (rows: readonly Row[], by: Sign["by"]): Sign[] =>
	rows.flatMap(({ at, steamId, target, userId }) =>
		target ? [{ at, by, steamId, target, userId: String(userId) }] : []
	);

const only = (key: string | undefined) => key ?? ({ $type: "string" } as const);

async function pressed(key: string | undefined, now: Date): Promise<Sign[]> {
	const rows = await ServerInterestModel.find({
		expiresAt: { $gt: now },
		...(key === undefined ? {} : { target: key }),
	})
		.select("createdAt steamId target userId")
		.sort({ expiresAt: -1 })
		.limit(ROWS_MAX)
		.lean();
	return signsOf(
		rows.map((row) => ({ ...row, at: row.createdAt })),
		"pick"
	);
}

/** Who has a place kept already is on the way there. */
async function queued(key: string | undefined, fresh: Date): Promise<Sign[]> {
	const rows = await ServerQueueModel.find({
		matchId: null,
		seenAt: { $gte: fresh },
		target: only(key),
	})
		.select("joinedAt steamId target userId")
		.limit(ROWS_MAX)
		.lean();
	return signsOf(
		rows.map((row) => ({ ...row, at: row.joinedAt })),
		"queue"
	);
}

async function challenging(
	key: string | undefined,
	fresh: Date
): Promise<Sign[]> {
	const rows = await ChallengeNowModel.find({
		seenAt: { $gte: fresh },
		state: { $ne: "ready" },
		wants: only(key),
	})
		.select("joinedAt steamId userId wants")
		.limit(ROWS_MAX)
		.lean();
	return signsOf(
		rows.map((row) => ({ ...row, at: row.joinedAt, target: row.wants })),
		"challenge"
	);
}

/**
 * Everybody who wants `key`, or anything without one, each player once. The
 * parties are a few seconds old at most, but for the one of `viewerId`.
 */
export async function loadWants(
	now: Date,
	{ key, viewerId = null }: { key?: string; viewerId?: string | null } = {}
): Promise<Map<string, Want[]>> {
	const fresh = new Date(now.getTime() - QUEUE_FRESH_MS);
	const viewer = viewerId ? new mongoose.Types.ObjectId(viewerId) : null;
	const [picks, queue, challenges, parties] = await Promise.all([
		pressed(key, now),
		queued(key, fresh),
		challenging(key, fresh),
		partySigns(viewer, now),
	]);
	return groupWants([
		...picks,
		...queue,
		...challenges,
		...parties.filter(({ target }) => key === undefined || target === key),
	]);
}
