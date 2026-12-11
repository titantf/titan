/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	dehydrate,
	hydrate,
	MutationObserver,
	onlineManager,
	QueryClient,
} from "@tanstack/react-query";
import type { ApiAttempt, ApiRequest, ReplayOutcome } from "./mutations";
import {
	apiMutationKey,
	describeReplay,
	isLastInScope,
	onReplayOutcome,
	registerMutationReplay,
	replayCopy,
} from "./mutations";

const attempt = (userId: string | null, key = "key-1"): ApiAttempt => ({
	key,
	req: { body: { status: "accepted" }, method: "POST", path: "/api/x" },
	userId,
	vars: { id: "t1" },
});

/** A mutation paused offline, persisted, and restored into a fresh client. */
async function restoredClient(made: ApiAttempt) {
	const before = new QueryClient();
	onlineManager.setOnline(false);
	const observer = new MutationObserver<string, Error, ApiAttempt>(before, {
		mutationFn: () => Promise.resolve("never runs offline"),
		mutationKey: apiMutationKey(),
		networkMode: "online",
	});
	observer.mutate(made).catch(() => undefined);
	await Promise.resolve();
	const state = dehydrate(before, {
		shouldDehydrateMutation: (m) => m.state.isPaused,
	});
	expect(state.mutations).toHaveLength(1);
	// Persisted as JSON: no functions survive.
	const persisted = JSON.parse(JSON.stringify(state));
	const after = new QueryClient();
	const sent: { key: string; req: ApiRequest }[] = [];
	return {
		after,
		persisted,
		sent,
		wire(currentUserId: string | null, fail?: Error) {
			registerMutationReplay(after, {
				currentUserId: () => Promise.resolve(currentUserId),
				send: (req, key) => {
					sent.push({ key, req });
					return fail ? Promise.reject(fail) : Promise.resolve({ ok: true });
				},
			});
			hydrate(after, persisted);
		},
	};
}

describe("offline mutations survive a restart", () => {
	test("a restored mutation replays the same request with the same key", async () => {
		const restored = await restoredClient(attempt("user-a"));
		restored.wire("user-a");
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations();
		expect(restored.sent).toEqual([
			{ key: "key-1", req: attempt("user-a").req },
		]);
		const [mutation] = restored.after.getMutationCache().getAll();
		expect(mutation?.state.status).toBe("success");
	});

	test("another account's restored mutation is dropped, never sent", async () => {
		const restored = await restoredClient(attempt("user-a"));
		restored.wire("user-b");
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		expect(restored.sent).toEqual([]);
		const [mutation] = restored.after.getMutationCache().getAll();
		expect(mutation?.state.status).toBe("error");
	});

	test("nothing is sent while signed out", async () => {
		const restored = await restoredClient(attempt("user-a"));
		restored.wire(null);
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		expect(restored.sent).toEqual([]);
	});
});

describe("replayed mutations report their outcome", () => {
	test("success and failure reach the shell, also when it subscribes late", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		const buy: ApiAttempt = {
			...attempt("user-a"),
			req: { method: "POST", path: "/api/market/listings/l1/buy" },
		};
		const restored = await restoredClient(buy);
		restored.wire("user-a", new Error("This item was already sold"));
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		const seen: ReplayOutcome[] = [];
		const off = onReplayOutcome((o) => seen.push(o));
		expect(seen).toEqual([
			{
				action: "Marketplace purchase",
				error: "This item was already sold",
				ok: false,
			},
		]);
		const ok = await restoredClient(attempt("user-a"));
		ok.wire("user-a");
		onlineManager.setOnline(true);
		await ok.after.resumePausedMutations();
		off();
		expect(seen[1]).toEqual({ action: "saved action", ok: true });
		expect(replayCopy(seen[0] as ReplayOutcome)).toBe(
			"Your offline Marketplace purchase failed: This item was already sold"
		);
	});

	test("describeReplay names actions from the stored path", () => {
		expect(
			describeReplay({ method: "POST", path: "/api/market/trades/t1/accept" })
		).toBe("trade accept");
		expect(
			describeReplay({ method: "POST", path: "/api/commerce/cart/checkout" })
		).toBe("shop purchase");
		expect(describeReplay(undefined)).toBe("saved action");
	});
});

describe("scoped mutations", () => {
	test("run one at a time in order; only the last of a burst is latest", async () => {
		onlineManager.setOnline(true);
		const client = new QueryClient();
		const order: string[] = [];
		const latest: boolean[] = [];
		const release: (() => void)[] = [];
		const make = () =>
			new MutationObserver<string, Error, string>(client, {
				mutationFn: (value) => {
					order.push(`start ${value}`);
					return new Promise<string>((resolve) => {
						release.push(() => resolve(value));
					});
				},
				mutationKey: apiMutationKey("prefs"),
				onSuccess: () => {
					latest.push(isLastInScope(client, "prefs"));
				},
				scope: { id: "prefs" },
			});
		const first = make().mutate("21:00");
		const second = make().mutate("22:00");
		await new Promise((resolve) => setTimeout(resolve, 5));
		// The second request waits for the first.
		expect(order).toEqual(["start 21:00"]);
		release.shift()?.();
		await first;
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(order).toEqual(["start 21:00", "start 22:00"]);
		release.shift()?.();
		await second;
		expect(latest).toEqual([false, true]);
		expect(isLastInScope(client)).toBe(true);
	});
});

describe("per-call callbacks", () => {
	test("a call's onSuccess is skipped once its screen unmounted", async () => {
		onlineManager.setOnline(true);
		const client = new QueryClient();
		let resolve: (value: string) => void = () => undefined;
		const observer = new MutationObserver<string, Error, string>(client, {
			mutationFn: () =>
				new Promise<string>((r) => {
					resolve = r;
				}),
			mutationKey: apiMutationKey(),
		});
		const unsubscribe = observer.subscribe(() => undefined);
		let navigated = false;
		const done = observer.mutate("sell", {
			onSuccess: () => {
				navigated = true;
			},
		});
		await new Promise((r) => setTimeout(r, 5));
		unsubscribe(); // the user pressed back before the answer
		resolve("ok");
		await done;
		expect(navigated).toBe(false);
	});
});
