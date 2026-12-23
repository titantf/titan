// A live stream is bound to the session it was opened with. The viewer is
// checked once, when the stream opens; this module ends the stream when that
// check would no longer come out the same, so the client opens a new stream
// and is checked again:
// - at once, from the hint feed's change stream: the session row is deleted
//   (sign-out, "sign out everywhere", a ban) or the user's role or ban flag
//   changes;
// - within LIVE_SESSION_RECHECK_MS, from a sweep that reads the session rows
//   and staff roles of the open streams in one query each (covers a session
//   that expired, a staff grant that ran out, a two-step check that is no
//   longer good, and changes made while the change stream was down).
import { hasRole } from "@hype/auth";
import { SessionModel, UserModel } from "@hype/db";
import { log } from "evlog";

import { errorMessage } from "../../lib/errors";
import { staffGrantExpired } from "../core/roles";
import { gateClosed, staffGateFor } from "../two-step/policy";
import { keyOf, type LiveRoute } from "./mapper";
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
	/** Session ids of the listed staff streams that may still see admin hints. */
	stillAdmin: (streams: StaffStream[], now: Date) => Promise<Set<string>>;
}

export interface StaffStream {
	sessionId: string;
	userId: string;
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
	stillAdmin: async (streams, now) => {
		const rows = await UserModel.find({
			_id: { $in: [...new Set(streams.map((stream) => stream.userId))] },
		})
			.select({ banned: 1, role: 1, steamId: 1 })
			.lean();
		const users = new Map(rows.map((row) => [String(row._id), row]));
		const allowed = await Promise.all(
			streams.map(async ({ sessionId, userId }) => {
				const row = users.get(userId);
				if (
					!(row && hasRole(row.role, "admin")) ||
					row.banned === true ||
					(await staffGrantExpired(row.steamId))
				) {
					return [];
				}
				const gate = await staffGateFor(
					{ id: userId, role: row.role },
					sessionId,
					now
				);
				return gate && !gateClosed(gate) ? [sessionId] : [];
			})
		);
		return new Set(allowed.flat());
	},
};

/**
 * End the open streams whose session is gone or expired, and the staff
 * streams whose user is no longer an admin or whose two-step sign-in is not
 * good any more. Returns how many ended.
 */
export async function sweepLiveSessions(
	now = new Date(),
	deps: SessionSweepDeps = databaseDeps
): Promise<number> {
	const sessionIds = new Set<string>();
	const staff = new Map<string, StaffStream>();
	for (const stream of openLiveStreams()) {
		if (stream.sessionId !== null) {
			sessionIds.add(stream.sessionId);
		}
		const { admin, userId } = stream.viewer;
		if (admin && userId !== null && stream.sessionId !== null) {
			staff.set(stream.sessionId, { sessionId: stream.sessionId, userId });
		}
	}
	if (sessionIds.size === 0) {
		return 0;
	}
	const [alive, admins] = await Promise.all([
		deps.liveSessions([...sessionIds], now),
		staff.size > 0
			? deps.stillAdmin([...staff.values()], now)
			: Promise.resolve(new Set<string>()),
	]);
	return closeLiveStreams(
		"session",
		(stream) =>
			(stream.sessionId !== null && !alive.has(stream.sessionId)) ||
			(stream.viewer.admin && !admins.has(stream.sessionId ?? ""))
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
