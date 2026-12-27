/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	CACHE_OWNER_KEY,
	claimCacheOwner,
	createSessionGate,
	type OwnerStorage,
	sessionStatus,
} from "./session-gate";

function memoryStorage(initial: Record<string, string> = {}): OwnerStorage & {
	data: Record<string, string>;
} {
	const data = { ...initial };
	return {
		data,
		getItem: (key) => Promise.resolve(data[key] ?? null),
		setItem: (key, value) => {
			data[key] = value;
			return Promise.resolve();
		},
	};
}

describe("cache owner", () => {
	test("another account signing in after an implicit sign-out clears the cache", async () => {
		// A's session expired (A → null), then B signs in (null → B): the old
		// check only cleared on a direct A → B switch.
		const storage = memoryStorage({ [CACHE_OWNER_KEY]: "user-a" });
		let cleared = 0;
		const result = await claimCacheOwner("user-b", storage, () => {
			cleared += 1;
			return Promise.resolve();
		});
		expect(result).toBe(true);
		expect(cleared).toBe(1);
		expect(storage.data[CACHE_OWNER_KEY]).toBe("user-b");
	});

	test("the same account keeps its offline cache", async () => {
		const storage = memoryStorage({ [CACHE_OWNER_KEY]: "user-a" });
		let cleared = 0;
		const result = await claimCacheOwner("user-a", storage, () => {
			cleared += 1;
			return Promise.resolve();
		});
		expect(result).toBe(false);
		expect(cleared).toBe(0);
	});

	test("an answer that lands after a sign-out never reaches the next account", async () => {
		const storage = memoryStorage();
		const cache = new Map<string, string>();
		const clear = () => {
			cache.clear();
			return Promise.resolve();
		};
		await claimCacheOwner("user-a", storage, clear);
		await clear(); // the sign-out
		cache.set("me", "user-a"); // a request of A that was still under way
		await claimCacheOwner("user-b", storage, clear);
		expect(cache.size).toBe(0);
	});

	test("a fresh install (no owner) claims without clearing", async () => {
		const storage = memoryStorage();
		expect(
			await claimCacheOwner("user-a", storage, () => Promise.reject())
		).toBe(false);
		expect(storage.data[CACHE_OWNER_KEY]).toBe("user-a");
	});
});

describe("session status", () => {
	const gate = (verifiedUserId: string | null | undefined) => ({
		restored: true,
		verifiedUserId,
	});

	test("a loading session is pending, not signed out (no Sign in flash)", () => {
		expect(
			sessionStatus({ isPending: true, userId: null }, gate(undefined)).status
		).toBe("pending");
		expect(
			sessionStatus({ isPending: false, userId: null }, gate(null)).status
		).toBe("signedOut");
	});

	test("a session is signed in only once its account owns the cache", () => {
		expect(
			sessionStatus({ isPending: false, userId: "user-b" }, gate("user-a"))
		).toEqual({ status: "pending", userId: null });
		expect(
			sessionStatus({ isPending: false, userId: "user-b" }, gate("user-b"))
		).toEqual({ status: "signedIn", userId: "user-b" });
	});

	test("whenVerified waits for the first check, or times out", async () => {
		const g = createSessionGate();
		const waiting = g.whenVerified(1000);
		g.setVerifiedUser("user-a");
		expect(await waiting).toBe("user-a");
		expect(await createSessionGate().whenVerified(5)).toBeNull();
	});

	test("the server snapshot is the stable, pending initial state", () => {
		const g = createSessionGate();
		const server = g.getServerState();
		expect(server).toEqual({ restored: false, verifiedUserId: undefined });
		g.markRestored();
		g.setVerifiedUser("user-a");
		// Same object every call (useSyncExternalStore requires a stable value).
		expect(g.getServerState()).toBe(server);
		expect(
			sessionStatus({ isPending: false, userId: "user-a" }, server).status
		).toBe("pending");
	});
});
