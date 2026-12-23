// "The launcher is running" (#1532): while a launcher holds its live stream
// (`GET /api/live?launcher=1`) it shows notifications itself, and browsers on
// the same network stay quiet (services/push/web-dispatch.ts). One row per
// stream, because the push job may run in another process.
import { LauncherPresenceModel, mongoose } from "@hype/db";
import { log } from "evlog";

import { errorMessage } from "../../lib/errors";
import { networkKey } from "../../lib/network-key";
import type { LiveCloseReason } from "./connection";
import { type OpenLiveStream, openLiveStreams } from "./streams";

export const LAUNCHER_BEAT_MS = 60_000;
/** A row outlives a crashed server or a missed beat only this long. */
export const LAUNCHER_FRESH_MS = 150_000;
/** Streams the server ends come back at once: the launcher still runs. */
const RECONNECT_GRACE_MS = 30_000;
const COMES_BACK: ReadonlySet<LiveCloseReason> = new Set([
	"feed",
	"max-age",
	"shutdown",
]);

const quietly = async (work: Promise<unknown>): Promise<void> => {
	try {
		await work;
	} catch (error) {
		log.warn({
			action: "live.launcher_presence_failed",
			error: errorMessage(error),
		});
	}
};

/** Mark `slot`'s launcher as running; the result ends it. Never throws. */
export function beginLauncherPresence(
	slot: Pick<OpenLiveStream, "ip" | "launcherId" | "viewer">
): (reason: LiveCloseReason | null) => Promise<void> {
	const { userId } = slot.viewer;
	if (userId === null) {
		return () => Promise.resolve();
	}
	const id = new mongoose.Types.ObjectId();
	slot.launcherId = String(id);
	const started = quietly(
		LauncherPresenceModel.create({
			_id: id,
			expiresAt: new Date(Date.now() + LAUNCHER_FRESH_MS),
			network: networkKey(slot.ip),
			userId,
		})
	);
	return async (reason) => {
		slot.launcherId = null;
		await started;
		await quietly(
			reason && COMES_BACK.has(reason)
				? LauncherPresenceModel.updateOne(
						{ _id: id },
						{ $set: { expiresAt: new Date(Date.now() + RECONNECT_GRACE_MS) } }
					).exec()
				: LauncherPresenceModel.deleteOne({ _id: id }).exec()
		);
	};
}

/** Keep the rows of this process's open launcher streams fresh. */
export async function beatLaunchers(now = Date.now()): Promise<void> {
	const ids = [...openLiveStreams()].flatMap((stream) =>
		stream.launcherId ? [stream.launcherId] : []
	);
	if (ids.length > 0) {
		await quietly(
			LauncherPresenceModel.updateMany(
				{ _id: { $in: ids } },
				{ $set: { expiresAt: new Date(now + LAUNCHER_FRESH_MS) } }
			).exec()
		);
	}
}

/** Beat every LAUNCHER_BEAT_MS; returns `stop`. */
export function startLauncherPresence(everyMs = LAUNCHER_BEAT_MS): () => void {
	const timer = setInterval(() => {
		beatLaunchers().catch(() => undefined);
	}, everyMs);
	timer.unref?.();
	return () => clearInterval(timer);
}
