// A live stream is bound to the session it was opened with. The viewer is
// checked once, when the stream opens; this module ends the stream when that
// check would no longer come out the same, so the client opens a new stream
// and is checked again:
// - at once, from the hint feed's change stream: the session row is deleted
//   (sign-out, "sign out everywhere", a ban) or the user's role or ban flag
//   changes;
// - within LIVE_SESSION_RECHECK_MS, from a sweep that reads the session rows
//   and staff roles of the open streams in one query each (covers a session
//   that expired, a staff grant that ran out, and changes made while the
//   change stream was down).
import { hasRole } from "@hype/auth";
import { SessionModel, UserModel } from "@hype/db";
import { log } from "evlog";

import { errorMessage } from "../../lib/errors";
import { staffGrantExpired } from "../core/roles";
import type { LiveRoute } from "./mapper";
import { keyOf } from "./mapper";
import {
	closeLiveSession,
	closeLiveStreams,
	closeLiveUser,
	openLiveStreams,
} from "./streams";

/** How often the open streams' sessions and staff roles are read again. */
export const LIVE_SESSION_RECHECK_MS = 30_000;

/** Feed routes that end streams instead of publishing hints. */
export const liveControlRoutes = (): LiveRoute[] => [
	{
		collection: SessionModel.collection.collectionName,
		control: (change) => {
			const id = keyOf(change);
			if (id) {
				closeLiveSession(id);
			}
		},
		name: "control:session-ended",
		operations: ["delete"],
	},
	{
		collection: UserModel.collection.collectionName,
		control: (change) => {
			const id = keyOf(change);
			if (id) {
				closeLiveUser(id);
			}
		},
		fields: ["banned", "role"],
		name: "control:user-changed",
		operations: ["update", "replace", "delete"],
	},
];

export interface SessionSweepDeps {
	/** Ids of the listed sessions that exist and have not expired. */
	liveSessions: (ids: string[], now: Date) => Promise<Set<string>>;
	/** Ids of the listed users who hold the admin role right now. */
	stillAdmin: (userIds: string[]) => Promise<Set<string>>;
}

const databaseDeps: SessionSweepDeps = {
	liveSessions: async (ids, now) => {
		const rows = await SessionModel.find({
			_id: { $in: ids },
			expiresAt: { $gt: now },
		})
			.select({ _id: 1 })
			.lean();
		return new Set(rows.map((row) => String(row._id)));
	},
	stillAdmin: async (userIds) => {
		const rows = await UserModel.find({ _id: { $in: userIds } })
			.select({ banned: 1, role: 1, steamId: 1 })
			.lean();
		const admins = new Set<string>();
		for (const row of rows) {
			if (
				row.banned !== true &&
				hasRole(row.role, "admin") &&
				// biome-ignore lint/performance/noAwaitInLoops: a handful of staff, cached 60 s
				!(await staffGrantExpired(row.steamId))
			) {
				admins.add(String(row._id));
			}
		}
		return admins;
	},
};

/**
 * End the open streams whose session is gone or expired, and the staff
 * streams whose user is no longer an admin. Returns how many ended.
 */
export async function sweepLiveSessions(
	now = new Date(),
	deps: SessionSweepDeps = databaseDeps
): Promise<number> {
	const sessionIds = new Set<string>();
	const adminIds = new Set<string>();
	for (const stream of openLiveStreams()) {
		if (stream.sessionId !== null) {
			sessionIds.add(stream.sessionId);
		}
		if (stream.viewer.admin && stream.viewer.userId !== null) {
			adminIds.add(stream.viewer.userId);
		}
	}
	if (sessionIds.size === 0) {
		return 0;
	}
	const [alive, admins] = await Promise.all([
		deps.liveSessions([...sessionIds], now),
		adminIds.size > 0
			? deps.stillAdmin([...adminIds])
			: Promise.resolve(new Set<string>()),
	]);
	return closeLiveStreams(
		"session",
		(stream) =>
			(stream.sessionId !== null && !alive.has(stream.sessionId)) ||
			(stream.viewer.admin &&
				stream.viewer.userId !== null &&
				!admins.has(stream.viewer.userId))
	);
}

/** Run the sweep every LIVE_SESSION_RECHECK_MS; returns `stop`. */
export function startSessionSweep(
	everyMs = LIVE_SESSION_RECHECK_MS,
	deps: SessionSweepDeps = databaseDeps
): () => void {
	let running = false;
	const timer = setInterval(() => {
		if (running) {
			return;
		}
		running = true;
		sweepLiveSessions(new Date(), deps)
			.catch((error: unknown) => {
				// The database is away: the next sweep tries again, and the
				// streams' maximum lifetime still applies.
				log.warn({
					action: "live.session_sweep_failed",
					error: errorMessage(error),
				});
			})
			.finally(() => {
				running = false;
			});
	}, everyMs);
	timer.unref?.();
	return () => clearInterval(timer);
}
