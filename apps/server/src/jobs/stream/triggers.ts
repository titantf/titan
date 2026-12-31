// Event triggers: jobs that run because a row was inserted (a notification
// to push, an activity to mirror, a seed request, a bulk opening) or because the
// live state of a server moved into the seeding state. A trigger does not run the
// job itself: it asks the delayed job queue for a run within `delayMs`
// (`triggerJobs`, one row per job), so a burst of events is one run, a run
// in progress is followed by one more, and a scheduler restart loses nothing.
// Each job keeps a slower backstop schedule (its own file).
import {
	ActivityModel,
	AdventCalendarModel,
	AutoOpeningModel,
	BlogPostModel,
	BulkJobModel,
	CalendarPostModel,
	EventModel,
	GameServerModel,
	GlobalLineModel,
	HeartbeatSeedModel,
	MapAddModel,
	type mongoose,
	NotificationModel,
	PostNoticeModel,
	SecretSantaEventModel,
	ServerLiveModel,
	SponsoredMapUploadModel,
	WorkshopPublishModel,
} from "@hype/db";

import type { ChangeEvent } from "../../lib/change-stream";
import { isSeedingAlertState } from "../../services/push/alerts";
import { liveRows } from "../../services/servers/live-state/read";
import { BRIDGED_ACTIVITY_TYPES } from "../../services/social/activity-bridge";
import { bulkJobs } from "../pkg-bulk-jobs";
import { postBells, pushDispatch, pushSeedingAlerts } from "../pkg-push";
import { mapAdds, sendSeeds } from "../pkg-servers";
import { activityBridgeJob, globalChatLinesJob } from "../pkg-social";
import { updatesHypeSyncJob } from "../pkg-updates";
import { workshopPublish } from "../pkg-workshop";
import { triggerJobs } from "../queue/store";
import type { Job } from "../types";
import type { StreamOperation, StreamRoute } from "./watcher";

/** Queue key of trigger rows (one per job). */
export const TRIGGER_KEY = "event";

export interface TriggerRule {
	collection: string;
	/** Coalescing window: the run starts at most this long after the first event. */
	delayMs: number;
	/** Updates count only when they touch one of these fields. */
	fields?: readonly string[];
	/** Whether a batch of accepted changes needs a run (default: always). */
	fires?: (changes: ChangeEvent[]) => Promise<boolean>;
	job: Job;
	/** `$match` on the change event, and its in-process twin. */
	match?: Record<string, unknown>;
	matches?: (change: ChangeEvent) => boolean;
	operations: readonly StreamOperation[];
}

const collectionOf = (model: { collection: { collectionName: string } }) =>
	model.collection.collectionName;

/** Push dispatch: a notification waiting for push was inserted. */
const notifications: TriggerRule = {
	collection: collectionOf(NotificationModel),
	delayMs: 1000,
	job: pushDispatch,
	match: { "fullDocument.push": true },
	matches: (change) => change.fullDocument?.push === true,
	operations: ["insert"],
};

/**
 * Post bells (#5094): a post was made by a player whose bell a follower turned
 * on. The wait lets its mentions be told first, so nobody hears twice.
 */
const newPosts: TriggerRule = {
	collection: collectionOf(PostNoticeModel),
	delayMs: 3000,
	job: postBells,
	operations: ["insert"],
};

const bridged = new Set<string>(BRIDGED_ACTIVITY_TYPES);

/** Activity bridge: a public, feed-worthy activity was inserted. */
const activities: TriggerRule = {
	collection: collectionOf(ActivityModel),
	delayMs: 2000,
	job: activityBridgeJob,
	match: {
		"fullDocument.type": { $in: [...BRIDGED_ACTIVITY_TYPES] },
		"fullDocument.visibility": "public",
	},
	matches: (change) =>
		change.fullDocument?.visibility === "public" &&
		bridged.has(String(change.fullDocument?.type)),
	operations: ["insert"],
};

/** All-server chat lines: one was put on the waiting list. */
const globalLines: TriggerRule = {
	collection: collectionOf(GlobalLineModel),
	delayMs: 1000,
	job: globalChatLinesJob,
	operations: ["insert"],
};

/** Send seeds: a "looking for players" request was inserted. */
const seeds: TriggerRule = {
	collection: collectionOf(HeartbeatSeedModel),
	delayMs: 1000,
	job: sendSeeds,
	match: { "fullDocument.broadcasted": false },
	matches: (change) => change.fullDocument?.broadcasted === false,
	operations: ["insert"],
};

/**
 * Seeding alerts: the live document of a server moved INTO the seeding state.
 * Its people come and go all the time, so firing on every change would run the
 * job far more often than its schedule; the last state per server is kept in
 * memory instead (a restart fires once for servers seeding at that moment: the
 * job's per favourite debounce makes that harmless).
 */
export function seedingTransitions() {
	const seeding = new Map<string, boolean>();
	return async (changes: ChangeEvent[]): Promise<boolean> => {
		const ids = changes.flatMap((change) => {
			const id = change.documentKey?._id;
			return id ? [id as mongoose.Types.ObjectId] : [];
		});
		if (ids.length === 0) {
			return false;
		}
		// The state now, not the one of each change: it is what the job reads.
		const changed = await ServerLiveModel.find(
			{ _id: { $in: ids } },
			{ serverId: 1 }
		).lean();
		const serverIds = changed.map((doc) => doc.serverId);
		const [rows, servers] = await Promise.all([
			liveRows(new Date(), serverIds),
			GameServerModel.find({ _id: { $in: serverIds } }, { tags: 1 }).lean(),
		]);
		const tags = new Map(servers.map((s) => [String(s._id), s.tags]));
		const up = new Map(rows.map((row) => [String(row.serverId), row]));
		let fire = false;
		for (const { serverId } of changed) {
			const server = String(serverId);
			const row = up.get(server);
			const state = row
				? isSeedingAlertState(row, tags.get(server) ?? [])
				: false;
			if (state && seeding.get(server) !== true) {
				fire = true;
			}
			seeding.set(server, state);
		}
		return fire;
	};
}

const seedingAlerts: TriggerRule = {
	collection: collectionOf(ServerLiveModel),
	delayMs: 2000,
	fields: ["locked", "map", "online", "players"],
	fires: seedingTransitions(),
	job: pushSeedingAlerts,
	operations: ["insert", "update"],
};

/**
 * Updates hub: a blog post, event, calendar post, Advent calendar or Secret Santa
 * round was created, changed or removed; its update row follows.
 */
const updatesSources: TriggerRule[] = [
	BlogPostModel,
	EventModel,
	CalendarPostModel,
	AdventCalendarModel,
	SecretSantaEventModel,
].map((model) => ({
	collection: collectionOf(model),
	delayMs: 5000,
	job: updatesHypeSyncJob,
	operations: ["insert", "update", "replace", "delete"],
}));

/** Workshop publishing: an item was accepted, removed or retried. */
const workshopPublishes: TriggerRule = {
	collection: collectionOf(WorkshopPublishModel),
	delayMs: 1000,
	fields: ["requestedAt"],
	job: workshopPublish,
	operations: ["insert", "update"],
};

/** Maps staff add (titantf/titan#1489): one was started or retried. */
const mapAddRequests: TriggerRule = {
	collection: collectionOf(MapAddModel),
	delayMs: 1000,
	fields: ["requestedAt"],
	job: mapAdds,
	operations: ["insert", "update"],
};

/** Maps of sponsors (titantf/titan#672): one was handed in, its files wait. */
const sponsoredMapChecks: TriggerRule = {
	collection: collectionOf(SponsoredMapUploadModel),
	delayMs: 1000,
	fields: ["submittedAt"],
	job: mapAdds,
	operations: ["update"],
};

/**
 * Bulk jobs: a player started one. A small opening for the reel is left out:
 * its own request works on it.
 */
const bulkStarts: TriggerRule = {
	collection: collectionOf(BulkJobModel),
	delayMs: 250,
	job: bulkJobs,
	match: { "fullDocument.reel": false, "fullDocument.status": "running" },
	matches: (change) =>
		change.fullDocument?.status === "running" &&
		change.fullDocument.reel === false,
	operations: ["insert"],
};

/** A new chest or Pet Egg that opens by itself (#2281); many at once are one job. */
const autoOpenings: TriggerRule = {
	collection: collectionOf(AutoOpeningModel),
	delayMs: 1500,
	job: bulkJobs,
	operations: ["insert"],
};

export const triggerRules: readonly TriggerRule[] = [
	notifications,
	newPosts,
	activities,
	globalLines,
	seeds,
	seedingAlerts,
	...updatesSources,
	workshopPublishes,
	mapAddRequests,
	sponsoredMapChecks,
	bulkStarts,
	autoOpenings,
];

/** Ask for a run of the rule's job (now + `delayMs` at the latest). */
export const requestRun = (rule: TriggerRule, now = Date.now()) =>
	triggerJobs([
		{
			key: TRIGGER_KEY,
			name: rule.job.name,
			runAt: new Date(now + rule.delayMs),
		},
	]);

/** The job stream route of a trigger rule. */
export function triggerRoute(rule: TriggerRule): StreamRoute {
	return {
		collection: rule.collection,
		...(rule.fields ? { fields: rule.fields } : {}),
		...(rule.match ? { match: rule.match } : {}),
		name: `trigger:${rule.job.name}`,
		onChanges: async (changes) => {
			const accepted = rule.matches ? changes.filter(rule.matches) : changes;
			if (accepted.length === 0) {
				return;
			}
			if (rule.fires && !(await rule.fires(accepted))) {
				return;
			}
			await requestRun(rule);
		},
		// Fresh start (no resume token): one run catches up on whatever
		// arrived while no stream ran (each job is a sweep).
		onFreshStart: () => requestRun(rule),
		operations: rule.operations,
	};
}
