// Event triggers: jobs that run because a row was inserted (a notification
// to push, an activity to mirror, a seed request to announce) or because a
// heartbeat moved a server into the seeding state. A trigger does not run the
// job itself: it asks the delayed job queue for a run within `delayMs`
// (`triggerJobs`, one row per job), so a burst of events is one run, a run
// in progress is followed by one more, and a scheduler restart loses nothing.
// Each job keeps a slower backstop schedule (its own file).
import {
	ActivityModel,
	AdventCalendarModel,
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	GameServerModel,
	HeartbeatPingModel,
	HeartbeatSeedModel,
	type mongoose,
	NotificationModel,
	PatchModel,
	SecretSantaEventModel,
	WorkshopPublishModel,
} from "@hype/db";

import type { ChangeEvent } from "../../lib/change-stream";
import { isSeedingAlertState } from "../../services/push/alerts";
import { BRIDGED_ACTIVITY_TYPES } from "../../services/social/activity-bridge";
import { pushDispatch, pushSeedingAlerts } from "../pkg-push";
import { sendSeeds } from "../pkg-servers";
import { activityBridgeJob } from "../pkg-social";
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
 * Seeding alerts: a heartbeat (`recordHeartbeat` sets `lastPingId` last)
 * moved a server INTO the seeding state. Servers heartbeat every minute, so
 * firing on every beat would run the job far more often than its old
 * schedule; the last state per server is kept in memory instead (a restart
 * fires once for servers seeding at that moment: the job's per favourite
 * debounce makes that harmless).
 */
export function seedingTransitions() {
	const seeding = new Map<string, boolean>();
	return async (changes: ChangeEvent[]): Promise<boolean> => {
		const pingIds = changes.flatMap((change) => {
			const id = change.updateDescription?.updatedFields?.lastPingId;
			return id ? [id as mongoose.Types.ObjectId] : [];
		});
		if (pingIds.length === 0) {
			return false;
		}
		const pings = await HeartbeatPingModel.find({ _id: { $in: pingIds } })
			.select({ locked: 1, map: 1, players: 1, serverId: 1, time: 1 })
			.sort({ time: 1 })
			.lean();
		let fire = false;
		for (const ping of pings) {
			const server = String(ping.serverId);
			const state = isSeedingAlertState({
				locked: ping.locked ?? false,
				map: ping.map ?? "",
				players: ping.players ?? 0,
			});
			if (state && seeding.get(server) !== true) {
				fire = true;
			}
			seeding.set(server, state);
		}
		return fire;
	};
}

const seedingAlerts: TriggerRule = {
	collection: collectionOf(GameServerModel),
	delayMs: 2000,
	fields: ["lastPingId"],
	fires: seedingTransitions(),
	job: pushSeedingAlerts,
	operations: ["update"],
};

/**
 * Updates hub: a blog post, patch note, event, calendar post, Advent calendar or Secret
 * Santa round was created, changed or removed; its update row follows.
 */
const updatesSources: TriggerRule[] = [
	BlogPostModel,
	PatchModel,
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

export const triggerRules: readonly TriggerRule[] = [
	notifications,
	activities,
	seeds,
	seedingAlerts,
	...updatesSources,
	workshopPublishes,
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
