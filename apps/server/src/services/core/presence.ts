import type { mongoose } from "@hype/db";
import { ProfileModel } from "@hype/db";

/** Legacy: a web user counts as online when lastseen_web is within 30 minutes (load_home.php). */
export const WEB_ONLINE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Heartbeat (legacy active_session.php): mark the user present on the web.
 * If they are not currently on a game server (status empty, "Web" or a
 * legacy numeric timestamp), status becomes "Web"; lastSeenWebAt = now.
 */
export async function touchWebPresence(
	userId: string | mongoose.Types.ObjectId,
	now = new Date()
): Promise<void> {
	await ProfileModel.updateOne(
		{ userId },
		[
			{
				$set: {
					lastSeenWebAt: now,
					status: {
						$cond: [
							{
								$or: [
									{ $eq: [{ $ifNull: ["$status", ""] }, ""] },
									{ $eq: ["$status", "Web"] },
									{
										$regexMatch: {
											input: { $ifNull: ["$status", ""] },
											regex: "^[0-9]+$",
										},
									},
								],
							},
							"Web",
							"$status",
						],
					},
				},
			},
		],
		{ updatePipeline: true }
	);
}

/** Beats closer together than this (reloads, extra tabs) are not written. */
export const PRESENCE_MIN_INTERVAL_MS = 30_000;
const lastBeats = new Map<string, number>();

/**
 * Per-process debounce for the web heartbeat: true when this user's beat
 * should be written, false when one was accepted within
 * `PRESENCE_MIN_INTERVAL_MS` (the caller answers `{ skipped: true }`
 * instead of a 429, so reloads and extra tabs do not log errors). Presence
 * has a 30-minute window, so dropping a duplicate beat loses nothing.
 */
export function acceptPresenceBeat(userId: string, now = Date.now()): boolean {
	const last = lastBeats.get(userId);
	if (last !== undefined && now - last < PRESENCE_MIN_INTERVAL_MS) {
		return false;
	}
	lastBeats.set(userId, now);
	if (lastBeats.size > 50_000) {
		for (const [id, at] of lastBeats) {
			if (now - at >= PRESENCE_MIN_INTERVAL_MS) {
				lastBeats.delete(id);
			}
		}
	}
	return true;
}
