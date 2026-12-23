// A stream ends when its session ends or its user's standing changes.
import { afterEach, describe, expect, test } from "bun:test";
import { SessionModel, UserModel } from "@hype/db";

import { routeAccepts } from "../../jobs/stream/watcher";
import type { ChangeEvent } from "../../lib/change-stream";
import { ANONYMOUS_VIEWER } from "./audience";
import type { LiveCloseReason } from "./connection";
import {
	liveControlRoutes,
	type SessionSweepDeps,
	sweepLiveSessions,
} from "./session-watch";
import {
	type LiveStreamOwner,
	openLiveStreams,
	releaseLiveStream,
	takeLiveStream,
} from "./streams";
import { oid } from "./test-helpers";

let ipSeq = 0;
function open(spec: Partial<LiveStreamOwner>) {
	ipSeq += 1;
	const stream = takeLiveStream({
		ip: `198.51.100.${ipSeq}`,
		presence: true,
		sessionId: null,
		viewer: ANONYMOUS_VIEWER,
		...spec,
	});
	let reason: LiveCloseReason | null = null;
	stream.close = (why) => {
		reason = why;
		releaseLiveStream(stream);
	};
	return { reason: () => reason };
}

const user = (n: number, session: number, admin = false) =>
	open({ sessionId: oid(session), viewer: { admin, userId: oid(n) } });

afterEach(() => {
	for (const stream of [...openLiveStreams()]) {
		releaseLiveStream(stream);
	}
});

const deps = (
	alive: number[],
	admins: number[]
): SessionSweepDeps & {
	asked: { admins: string[][]; sessions: string[][] };
} => {
	const asked = { admins: [] as string[][], sessions: [] as string[][] };
	return {
		asked,
		liveSessions: (ids) => {
			asked.sessions.push([...ids].sort());
			return Promise.resolve(
				new Set(alive.map(oid).filter((id) => ids.includes(id)))
			);
		},
		stillAdmin: (streams) => {
			const ids = streams.map((stream) => stream.sessionId);
			asked.admins.push([...ids].sort());
			return Promise.resolve(
				new Set(admins.map(oid).filter((id) => ids.includes(id)))
			);
		},
	};
};

describe("the session sweep", () => {
	test("ends the streams whose session is gone or expired, in one read", async () => {
		const kept = user(1, 11);
		const ended = [user(2, 12), user(2, 12)];
		const anonymous = open({});
		const check = deps([11], []);
		expect(await sweepLiveSessions(new Date(), check)).toBe(2);
		expect(check.asked.sessions).toEqual([[oid(11), oid(12)]]);
		expect(check.asked.admins).toEqual([]);
		expect(ended.map((s) => s.reason())).toEqual(["session", "session"]);
		expect(kept.reason()).toBeNull();
		expect(anonymous.reason()).toBeNull();
	});

	test("ends a staff stream that may no longer see admin hints", async () => {
		const admin = user(1, 11, true);
		const demoted = user(2, 12, true);
		const plain = user(3, 13);
		// The same person on a device whose two-step check has run out.
		const unchecked = user(1, 14, true);
		const check = deps([11, 12, 13, 14], [11]);
		expect(await sweepLiveSessions(new Date(), check)).toBe(2);
		expect(check.asked.admins).toEqual([[oid(11), oid(12), oid(14)]]);
		expect(demoted.reason()).toBe("session");
		expect(unchecked.reason()).toBe("session");
		expect(admin.reason()).toBeNull();
		expect(plain.reason()).toBeNull();
	});

	test("reads nothing while only signed-out streams are open", async () => {
		open({});
		const check = deps([], []);
		expect(await sweepLiveSessions(new Date(), check)).toBe(0);
		expect(check.asked.sessions).toEqual([]);
	});
});

describe("the control routes of the feed", () => {
	const routes = liveControlRoutes();
	const run = (change: ChangeEvent) => {
		for (const route of routes) {
			if (routeAccepts(route, change)) {
				route.control?.(change);
			}
		}
	};

	test("a deleted session row ends that session's streams at once", () => {
		const mine = user(1, 11);
		const other = user(1, 12);
		run({
			_id: 1,
			documentKey: { _id: oid(11) },
			ns: { coll: SessionModel.collection.collectionName },
			operationType: "delete",
		});
		expect(mine.reason()).toBe("session");
		expect(other.reason()).toBeNull();
	});

	test("a role or ban change ends every stream of that user; other user fields do not", () => {
		const first = user(1, 11, true);
		const second = user(1, 12, true);
		const other = user(2, 13);
		const coll = UserModel.collection.collectionName;
		run({
			_id: 1,
			documentKey: { _id: oid(1) },
			ns: { coll },
			operationType: "update",
			updateDescription: { updatedFields: { name: "new name" } },
		});
		expect(first.reason()).toBeNull();
		run({
			_id: 2,
			documentKey: { _id: oid(1) },
			ns: { coll },
			operationType: "update",
			updateDescription: { updatedFields: { role: "user" } },
		});
		expect([first.reason(), second.reason()]).toEqual(["session", "session"]);
		expect(other.reason()).toBeNull();
		run({
			_id: 3,
			documentKey: { _id: oid(2) },
			ns: { coll },
			operationType: "update",
			updateDescription: { updatedFields: { banned: true } },
		});
		expect(other.reason()).toBe("session");
	});

	test("control routes publish no hints", () => {
		for (const route of routes) {
			expect(route.hints).toBeUndefined();
		}
	});
});
