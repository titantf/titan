/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	badgeCount,
	becameGranted,
	createPendingReads,
	keysForPush,
	reminderChange,
	reminderFailureCopy,
	shouldRegisterOnReturn,
	shouldRegisterPush,
	shouldSoftAsk,
} from "./push-state";
import { keys } from "./query-keys";

describe("push registration", () => {
	test("a phone removed from the device list is not registered again on start", () => {
		expect(shouldRegisterPush({ optedOut: true, permission: "granted" })).toBe(
			false
		);
		// …until the user turns push on for it again.
		expect(
			shouldRegisterPush({ force: true, optedOut: true, permission: "granted" })
		).toBe(true);
		expect(shouldRegisterPush({ optedOut: false, permission: "granted" })).toBe(
			true
		);
		expect(
			shouldRegisterPush({ force: true, optedOut: false, permission: "denied" })
		).toBe(false);
	});

	test("permission granted outside the app triggers a registration", () => {
		expect(becameGranted("denied", "granted")).toBe(true);
		expect(becameGranted("undetermined", "granted")).toBe(true);
		expect(becameGranted(null, "granted")).toBe(true);
		expect(becameGranted("granted", "granted")).toBe(false);
		expect(becameGranted("granted", "denied")).toBe(false);
	});

	test("a registration that failed is tried again on return to the app", () => {
		const granted = { next: "granted", previous: "granted" } as const;
		expect(shouldRegisterOnReturn({ ...granted, lastTryFailed: true })).toBe(
			true
		);
		expect(shouldRegisterOnReturn({ ...granted, lastTryFailed: false })).toBe(
			false
		);
		expect(
			shouldRegisterOnReturn({
				lastTryFailed: false,
				next: "granted",
				previous: "denied",
			})
		).toBe(true);
		expect(
			shouldRegisterOnReturn({
				lastTryFailed: true,
				next: "denied",
				previous: "granted",
			})
		).toBe(false);
	});
});

describe("pending reads (push tapped before the session loaded)", () => {
	test("are kept until a user is signed in, then sent once", async () => {
		const reads = createPendingReads();
		reads.add("n1");
		reads.add("n1");
		reads.add("n2");
		const sent: string[][] = [];
		expect(
			await reads.flush((ids) => {
				sent.push(ids);
				return Promise.resolve();
			})
		).toBe(2);
		expect(sent).toEqual([["n1", "n2"]]);
		expect(await reads.flush(() => Promise.reject(new Error("unused")))).toBe(
			0
		);
	});

	test("a failed send keeps them for the next try", async () => {
		const reads = createPendingReads();
		reads.add("n1");
		await expect(
			reads.flush(() => Promise.reject(new Error("offline")))
		).rejects.toThrow("offline");
		expect(reads.size).toBe(1);
	});
});

describe("foreground pushes (native-push-foreground-stale)", () => {
	const has = (list: (readonly unknown[])[], key: readonly unknown[]) =>
		list.some((k) => JSON.stringify(k) === JSON.stringify(key));

	test("every push refreshes the inbox and the unread count", () => {
		const out = keysForPush({ type: "summary", url: "/notifications" });
		expect(has(out, keys.notifications())).toBe(true);
		expect(has(out, keys.me())).toBe(true);
		expect(has(out, keys.tradeCounts())).toBe(false);
		expect(keysForPush(null).length).toBe(2);
	});

	test("trade and event pushes refresh their lists", () => {
		const trade = keysForPush({ type: "trade.received", url: "/trading" });
		expect(has(trade, keys.tradesAll())).toBe(true);
		expect(has(trade, keys.tradeCounts())).toBe(true);
		expect(has(keysForPush({ type: "event.reminder" }), keys.events())).toBe(
			true
		);
	});

	test("badge = unread count, never negative or fractional", () => {
		expect(badgeCount(3)).toBe(3);
		expect(badgeCount(0)).toBe(0);
		expect(badgeCount(-2)).toBe(0);
		expect(badgeCount(2.7)).toBe(2);
		expect(badgeCount(undefined)).toBe(0);
		expect(badgeCount(null)).toBe(0);
	});
});

describe("an event reminder follows its event (#2471)", () => {
	const now = Date.parse("2026-12-26T12:00:00Z");
	const after = (minutes: number) =>
		new Date(now + minutes * 60_000).toISOString();
	const entry = { at: after(45), startAt: after(60) };
	const event = (startAt: string, deleted = false) => ({
		deleted,
		startAt,
		title: "Raid",
	});

	test("stays when the start did not move", () => {
		expect(reminderChange(entry, event(after(60)), now)).toBe("keep");
		// Set by an older version: only the time it rings is known.
		expect(reminderChange({ at: after(45) }, event(after(60)), now)).toBe(
			"keep"
		);
		// It rang; the event starts in 5 minutes. Do not ring again.
		const rang = { at: after(-10), startAt: after(5) };
		expect(reminderChange(rang, event(after(5)), now)).toBe("keep");
	});

	test("moves with the start, closer when little time is left", () => {
		expect(reminderChange(entry, event(after(120)), now)).toEqual({
			minutes: 15,
		});
		expect(reminderChange(entry, event(after(8)), now)).toEqual({
			minutes: 7,
		});
	});

	test("goes with an event that is gone, removed or started", () => {
		expect(reminderChange(entry, null, now)).toBe("remove");
		expect(reminderChange(entry, event(after(60), true), now)).toBe("remove");
		expect(reminderChange(entry, event(after(-1)), now)).toBe("remove");
		expect(reminderChange(entry, event(after(0.5)), now)).toBe("remove");
	});
});

describe("push permission flow (native-push-permission-flow)", () => {
	test("offered once after sign-in, only while the OS can still ask", () => {
		expect(shouldSoftAsk({ asked: false, permission: "undetermined" })).toBe(
			true
		);
		expect(shouldSoftAsk({ asked: true, permission: "undetermined" })).toBe(
			false
		);
		for (const permission of ["granted", "denied", "unsupported"] as const) {
			expect(shouldSoftAsk({ asked: false, permission })).toBe(false);
		}
	});

	test("each reminder failure says why; denied offers Settings", () => {
		expect(reminderFailureCopy("denied").action).toBe("settings");
		expect(reminderFailureCopy("too-late").action).toBeNull();
		expect(reminderFailureCopy("unsupported").action).toBeNull();
		const labels = new Set(
			(["denied", "too-late", "unsupported"] as const).map(
				(r) => reminderFailureCopy(r).label
			)
		);
		expect(labels.size).toBe(3);
	});
});
