// Web presence from open live streams.
import { afterEach, describe, expect, test } from "bun:test";

import { ANONYMOUS_VIEWER } from "./audience";
import type { PresenceDeps } from "./presence";
import { beatLivePresence, beatOpenStreams } from "./presence";
import { openLiveStreams, releaseLiveStream, takeLiveStream } from "./streams";
import { oid } from "./test-helpers";

afterEach(() => {
	for (const stream of [...openLiveStreams()]) {
		releaseLiveStream(stream);
	}
});

function fakeDeps(accept: (userId: string) => boolean = () => true) {
	const touched: string[] = [];
	const deps: PresenceDeps = {
		accept,
		touch: (userId) => {
			touched.push(userId);
			return Promise.resolve();
		},
	};
	return { deps, touched };
}

describe("presence from streams", () => {
	test("each user with an open stream that carries presence is marked present once", async () => {
		const user = (n: number) => ({ admin: false, userId: oid(n) });
		takeLiveStream({
			ip: "198.51.100.1",
			presence: true,
			sessionId: oid(11),
			viewer: user(1),
		});
		takeLiveStream({
			ip: "198.51.100.1",
			presence: true,
			sessionId: oid(12),
			viewer: user(1),
		});
		takeLiveStream({
			ip: "198.51.100.2",
			presence: true,
			sessionId: oid(13),
			viewer: user(2),
		});
		// The desktop launcher and the mobile app do not ask for it.
		takeLiveStream({
			ip: "198.51.100.3",
			presence: false,
			sessionId: oid(14),
			viewer: user(3),
		});
		// Signed out: nobody to mark.
		takeLiveStream({
			ip: "198.51.100.4",
			presence: true,
			sessionId: null,
			viewer: ANONYMOUS_VIEWER,
		});
		const { deps, touched } = fakeDeps();
		expect(await beatOpenStreams(deps)).toBe(2);
		expect(touched.sort()).toEqual([oid(1), oid(2)]);
	});

	test("a debounced beat is not written, and a failed write does not throw", async () => {
		const skipped = fakeDeps(() => false);
		expect(await beatLivePresence(oid(1), skipped.deps)).toBe(false);
		expect(skipped.touched).toEqual([]);
		const failing: PresenceDeps = {
			accept: () => true,
			touch: () => Promise.reject(new Error("database away")),
		};
		expect(await beatLivePresence(oid(1), failing)).toBe(false);
	});
});
