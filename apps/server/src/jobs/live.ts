// Live job wiring of the scheduler process: the delayed job dispatcher and
// the job change stream that feeds it (records arm their due times, inserts
// trigger runs, new or moved queue rows wake the dispatcher early).
import { DelayedJobModel } from "@hype/db";
import { log } from "evlog";

import type { ChangeEvent } from "../lib/change-stream";
import { type Dispatcher, startDispatcher } from "./queue/dispatcher";
import { armRules } from "./stream/arm-rules";
import { armRoute } from "./stream/arming";
import { medalRoutes } from "./stream/medal-routes";
import { triggerRoute, triggerRules } from "./stream/triggers";
import {
	type JobStream,
	type JobStreamOptions,
	type StreamRoute,
	startJobStream,
} from "./stream/watcher";

/** The due time a queue row change carries (insert: the row, update: the new runAt). */
const runAtOf = (change: ChangeEvent): Date | null => {
	const value =
		change.updateDescription?.updatedFields?.runAt ??
		change.fullDocument?.runAt;
	return value instanceof Date ? value : null;
};

/** Wake the dispatcher when a row is added or moved (its earliest runAt). */
export function queueRoute(dispatcher: Dispatcher): StreamRoute {
	return {
		collection: DelayedJobModel.collection.collectionName,
		fields: ["runAt"],
		name: "queue:wake",
		onChanges: (changes) => {
			const times = changes.flatMap((c) => {
				const at = runAtOf(c);
				return at ? [at.getTime()] : [];
			});
			if (times.length > 0) {
				dispatcher.wake(new Date(Math.min(...times)));
			}
			return Promise.resolve();
		},
		operations: ["insert", "update", "replace"],
	};
}

/** Every route of the job stream but the medals' (./stream/medal-routes.ts). */
export const jobStreamRoutes = (dispatcher: Dispatcher): StreamRoute[] => [
	queueRoute(dispatcher),
	...armRules.map(armRoute),
	...triggerRules.map(triggerRoute),
];

export interface LiveJobs {
	close: () => Promise<void>;
	dispatcher: Dispatcher;
	/** "running" while the change stream is up. */
	streamState: () => "running" | "unavailable";
}

/**
 * Start the dispatcher and the job stream (scheduler process only). Without
 * a change stream (no replica set) the dispatcher still runs queued rows,
 * looking every QUEUE_FALLBACK_WAKE_MS, and the backstop schedules cover
 * the records nobody armed.
 */
export async function startLiveJobs(
	options: Pick<JobStreamOptions, "watch"> = {}
): Promise<LiveJobs> {
	const dispatcher = startDispatcher();
	let stream: JobStream | null = null;
	try {
		const routes = [...jobStreamRoutes(dispatcher), ...(await medalRoutes())];
		stream = await startJobStream(routes, {
			...options,
			onState: (up) => dispatcher.setStreamUp(up),
		});
	} catch (error) {
		log.error({
			action: "job.stream.start_failed",
			error: error instanceof Error ? error.message : String(error),
		});
	}
	return {
		close: async () => {
			await stream?.close();
			await dispatcher.stop();
		},
		dispatcher,
		streamState: () => stream?.state() ?? "unavailable",
	};
}
