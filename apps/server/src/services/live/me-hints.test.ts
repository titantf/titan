// A change of the player's profile (a balance, the score) says so in its `me`
// hint, so an open page does not look for a new mention after it. A
// notification, alone or together with such a change, still makes it look.
import { afterEach, describe, expect, test } from "bun:test";
import { ME_PROFILE_HINT } from "@hype/contracts/live";
import { NotificationModel, ProfileModel } from "@hype/db";

import type { ChangeEvent } from "../../lib/change-stream";
import type { LiveViewer } from "./audience";
import { LiveHub } from "./hub";
import type { LiveDoc } from "./mapper";
import {
	closeLiveConnections,
	connectLive,
	hintsOf,
	oid,
	sleep,
	until,
} from "./test-helpers";
import { liveTopicRoutes } from "./topic-routes";

afterEach(closeLiveConnections);

const ALICE = oid(0xa1);
const alice: LiveViewer = { admin: false, userId: ALICE };
const bob: LiveViewer = { admin: false, userId: oid(0xb0) };

/** Publishes what the table makes of one change, as the feed does. */
function publish(
	hub: LiveHub,
	model: { collection: { collectionName: string } },
	operationType: string,
	doc: LiveDoc
) {
	const change: ChangeEvent = {
		_id: 1,
		documentKey: { _id: oid(0xd0) },
		ns: { coll: model.collection.collectionName },
		operationType,
	};
	for (const route of liveTopicRoutes()) {
		if (
			route.collection === model.collection.collectionName &&
			(route.operations as readonly string[]).includes(operationType)
		) {
			for (const spec of route.hints?.(doc, change) ?? []) {
				hub.hint(spec);
			}
		}
	}
}

const profileChanged = (hub: LiveHub) =>
	publish(hub, ProfileModel, "update", { userId: ALICE });
const notified = (hub: LiveHub) =>
	publish(hub, NotificationModel, "insert", { recipientId: ALICE });

/** The `me` hints that make a page look for a mention: before, and now. */
const looks = (hints: { id?: string; topic: string }[]) => {
	const mine = hints.filter(({ topic }) => topic === "me");
	return {
		before: mine.length,
		now: mine.filter(({ id }) => id !== ME_PROFILE_HINT).length,
	};
};

describe("the `me` hint", () => {
	test("ten profile changes and one notification: one look instead of eleven", async () => {
		const hub = new LiveHub();
		const { sink } = connectLive(hub, alice);
		for (let change = 1; change <= 10; change += 1) {
			profileChanged(hub);
			// biome-ignore lint/performance/noAwaitInLoops: each goes out in its own frame
			await until(() => hintsOf(sink).length === change);
		}
		expect(looks(hintsOf(sink))).toEqual({ before: 10, now: 0 });
		notified(hub);
		await until(() => hintsOf(sink).length === 11);
		expect(looks(hintsOf(sink))).toEqual({ before: 11, now: 1 });
	});

	test("a notification is never lost in a profile change of the same moment", async () => {
		for (const changes of [
			[profileChanged, notified],
			[notified, profileChanged],
		]) {
			const hub = new LiveHub();
			const { sink } = connectLive(hub, alice);
			for (const change of changes) {
				change(hub);
			}
			// biome-ignore lint/performance/noAwaitInLoops: one order after the other
			await until(() => hintsOf(sink).length > 0);
			expect(hintsOf(sink)).toEqual([{ topic: "me" }]);
		}
	});

	test("still reaches its player only", async () => {
		const hub = new LiveHub();
		const mine = connectLive(hub, alice);
		const other = connectLive(hub, bob);
		profileChanged(hub);
		await until(() => hintsOf(mine.sink).length > 0);
		await sleep(40);
		expect(hintsOf(mine.sink)).toEqual([{ id: ME_PROFILE_HINT, topic: "me" }]);
		expect(hintsOf(other.sink)).toEqual([]);
	});
});
