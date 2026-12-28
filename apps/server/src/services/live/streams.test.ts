// Caps on open live streams, and ending them by session or user.
import { afterEach, describe, expect, test } from "bun:test";

import { HttpError } from "../../lib/errors";
import { ANONYMOUS_VIEWER } from "./audience";
import type { LiveCloseReason } from "./connection";
import {
	closeLiveSession,
	closeLiveStreams,
	closeLiveUser,
	LIVE_STREAMS_MAX,
	LIVE_STREAMS_PER_IP,
	LIVE_STREAMS_PER_NETWORK,
	LIVE_STREAMS_PER_SESSION,
	LIVE_STREAMS_PER_USER,
	type LiveStreamOwner,
	liveStreamCount,
	type OpenLiveStream,
	openLiveStreams,
	releaseLiveStream,
	takeLiveStream,
} from "./streams";
import { oid } from "./test-helpers";

let ipSeq = 0;
const freshIp = () => {
	ipSeq += 1;
	return `198.51.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`;
};

const owner = (over: Partial<LiveStreamOwner> = {}): LiveStreamOwner => ({
	ip: freshIp(),
	presence: true,
	sessionId: null,
	viewer: ANONYMOUS_VIEWER,
	...over,
});

const signedIn = (user: number, session: number, ip = freshIp()) =>
	owner({
		ip,
		sessionId: oid(session),
		viewer: { admin: false, userId: oid(user) },
	});

/** Take a stream whose `close` releases it, as the route's does. */
function open(spec: LiveStreamOwner): OpenLiveStream & {
	reason: () => LiveCloseReason | null;
} {
	const stream = takeLiveStream(spec);
	let reason: LiveCloseReason | null = null;
	stream.close = (why) => {
		reason = why;
		releaseLiveStream(stream);
	};
	return Object.assign(stream, { reason: () => reason });
}

const refused = (spec: LiveStreamOwner): string => {
	try {
		takeLiveStream(spec);
	} catch (error) {
		expect(error).toBeInstanceOf(HttpError);
		expect((error as HttpError).status).toBe(429);
		expect((error as HttpError).code).toBe("RATE_LIMITED");
		return (error as HttpError).message;
	}
	throw new Error("the stream was not refused");
};

afterEach(() => {
	for (const stream of [...openLiveStreams()]) {
		releaseLiveStream(stream);
	}
});

describe("caps", () => {
	test("streams per session", () => {
		for (let i = 0; i < LIVE_STREAMS_PER_SESSION; i += 1) {
			open(signedIn(1, 1));
		}
		expect(refused(signedIn(1, 1))).toContain("session");
		// Another session of the same user still fits.
		open(signedIn(1, 2));
		expect(liveStreamCount()).toBe(LIVE_STREAMS_PER_SESSION + 1);
	});

	test("streams per user over all sessions", () => {
		for (let i = 0; i < LIVE_STREAMS_PER_USER; i += 1) {
			open(signedIn(1, 100 + i));
		}
		expect(refused(signedIn(1, 999))).toContain("account");
		open(signedIn(2, 998));
	});

	test("signed-out streams per address, with one IPv6 /64 as one address", () => {
		const ip = "203.0.113.9";
		for (let i = 0; i < LIVE_STREAMS_PER_IP; i += 1) {
			open(owner({ ip }));
		}
		expect(refused(owner({ ip }))).toContain("address");
		open(owner({ ip: "203.0.113.10" }));

		for (let i = 0; i < LIVE_STREAMS_PER_IP; i += 1) {
			open(owner({ ip: `2001:db8:1:2::${(i + 1).toString(16)}` }));
		}
		expect(refused(owner({ ip: "2001:db8:1:2:ffff::1" }))).toContain("address");
		open(owner({ ip: "2001:db8:1:3::1" }));
	});

	test("a school full of signed-in players fits behind one address", () => {
		const ip = "203.0.113.20";
		for (let i = 0; i < LIVE_STREAMS_PER_NETWORK - 1; i += 1) {
			open(signedIn(1000 + i, 2000 + i, ip));
		}
		// They take no place of the signed-out visitors there.
		open(owner({ ip }));
		// One address still can not fill the process.
		expect(refused(signedIn(5, 5, ip))).toContain("network");
		expect(refused(owner({ ip }))).toContain("network");
		open(signedIn(5, 5, "203.0.113.21"));
	});

	test("streams per IPv6 /48, however many /64s they come from", () => {
		const subnets = LIVE_STREAMS_PER_NETWORK / LIVE_STREAMS_PER_IP;
		for (let net = 0; net < subnets; net += 1) {
			for (let i = 0; i < LIVE_STREAMS_PER_IP; i += 1) {
				open(
					owner({
						ip: `2001:db8:7:${net.toString(16)}::${(i + 1).toString(16)}`,
					})
				);
			}
		}
		// A fresh /64 of the same /48 is full, another /48 is not.
		expect(refused(owner({ ip: "2001:db8:7:ff::1" }))).toContain("network");
		open(owner({ ip: "2001:db8:8:ff::1" }));
		// IPv4 addresses are networks of their own.
		for (let i = 0; i < LIVE_STREAMS_PER_IP; i += 1) {
			open(owner({ ip: "198.18.0.1" }));
		}
		expect(refused(owner({ ip: "198.18.0.1" }))).toContain("address");
	});

	test("streams of the whole process", () => {
		for (let i = 0; i < LIVE_STREAMS_MAX; i += 1) {
			takeLiveStream(owner());
		}
		expect(refused(owner())).toContain("server");
		expect(liveStreamCount()).toBe(LIVE_STREAMS_MAX);
	});

	test("a released stream frees its place", () => {
		const streams = Array.from({ length: LIVE_STREAMS_PER_SESSION }, () =>
			open(signedIn(1, 1))
		);
		refused(signedIn(1, 1));
		releaseLiveStream(streams[0] as OpenLiveStream);
		open(signedIn(1, 1));
		expect(liveStreamCount()).toBe(LIVE_STREAMS_PER_SESSION);
	});
});

describe("ending streams", () => {
	test("by session: only that session's streams", () => {
		const mine = [open(signedIn(1, 1)), open(signedIn(1, 1))];
		const otherSession = open(signedIn(1, 2));
		const otherUser = open(signedIn(2, 3));
		const anonymous = open(owner());
		expect(closeLiveSession(oid(1))).toBe(2);
		expect(mine.map((s) => s.reason())).toEqual(["session", "session"]);
		expect([otherSession, otherUser, anonymous].map((s) => s.reason())).toEqual(
			[null, null, null]
		);
		expect(liveStreamCount()).toBe(3);
	});

	test("by user: every session of that user", () => {
		const mine = [open(signedIn(1, 1)), open(signedIn(1, 2))];
		const other = open(signedIn(2, 3));
		expect(closeLiveUser(oid(1))).toBe(2);
		expect(mine.map((s) => s.reason())).toEqual(["session", "session"]);
		expect(other.reason()).toBeNull();
	});

	test("all at once", () => {
		const streams = [open(owner()), open(signedIn(1, 1))];
		expect(closeLiveStreams("feed")).toBe(2);
		expect(streams.map((s) => s.reason())).toEqual(["feed", "feed"]);
		expect(liveStreamCount()).toBe(0);
	});
});
