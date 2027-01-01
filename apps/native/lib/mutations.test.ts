/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	dehydrate,
	hydrate,
	MutationObserver,
	onlineManager,
	QueryClient,
} from "@tanstack/react-query";

import {
	type ApiAttempt,
	type ApiRequest,
	apiMutationKey,
	describeReplay,
	findUnconfirmed,
	isLastInScope,
	onReplayOutcome,
	type ReplayOutcome,
	registerMutationReplay,
	replayCopy,
	resumeInFlight,
	sameRequest,
	shouldPersistMutation,
} from "./mutations";
import { ApiError, RequestTimeoutError } from "./request";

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
		wire(
			currentUserId: string | null,
			fail?: Error,
			answer: unknown = { ok: true }
		) {
			registerMutationReplay(after, {
				currentUserId: () => Promise.resolve(currentUserId),
				keepText: (req) => Promise.resolve(req.path.startsWith("/api/forum")),
				send: (req, key) => {
					sent.push({ key, req });
					return fail ? Promise.reject(fail) : Promise.resolve(answer);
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
	test("a post of a player who was signed out meanwhile keeps its text", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		const restored = await restoredClient({
			...attempt("user-a"),
			req: { method: "POST", path: "/api/forum/threads/t1/comments" },
		});
		restored.wire(null);
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		const seen: ReplayOutcome[] = [];
		onReplayOutcome((outcome) => seen.push(outcome))();
		expect(seen.map(replayCopy)).toEqual([
			"Your forum reply failed and your text is saved: You were signed out",
		]);
	});

	test("a session that ended on the server reads as signed out", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		const restored = await restoredClient({
			...attempt("user-a"),
			req: { method: "POST", path: "/api/forum/threads/t1/comments" },
		});
		restored.wire(
			"user-a",
			new ApiError(401, "UNAUTHORIZED", "Sign in required")
		);
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		const seen: ReplayOutcome[] = [];
		onReplayOutcome((outcome) => seen.push(outcome))();
		expect(seen.map(replayCopy)).toEqual([
			"Your forum reply failed and your text is saved: You were signed out",
		]);
	});

	test("success and failure reach the shell, also when it subscribes late", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		const buy: ApiAttempt = {
			...attempt("user-a"),
			req: { method: "POST", path: "/api/market/listings/l1/buy" },
		};
		const restored = await restoredClient(buy);
		restored.wire(
			"user-a",
			new ApiError(409, "LISTING_SOLD", "This item was already sold")
		);
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		const seen: ReplayOutcome[] = [];
		const off = onReplayOutcome((o) => seen.push(o));
		expect(seen).toEqual([
			{
				action: "Market purchase",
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
			"Your Market purchase failed: This item was already sold"
		);
	});

	test("a refused forum post says that its text is saved", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		const restored = await restoredClient({
			...attempt("user-a"),
			req: { method: "POST", path: "/api/forum/threads/t1/comments" },
		});
		restored.wire(
			"user-a",
			new ApiError(403, "THREAD_LOCKED", "This thread is locked")
		);
		onlineManager.setOnline(true);
		await restored.after.resumePausedMutations().catch(() => undefined);
		const seen: ReplayOutcome[] = [];
		onReplayOutcome((outcome) => seen.push(outcome))();
		expect(seen.map(replayCopy)).toEqual([
			"Your forum reply failed and your text is saved: This thread is locked",
		]);
	});

	test("describeReplay names actions from the stored path", () => {
		expect(
			describeReplay({ method: "POST", path: "/api/market/trades/t1/accept" })
		).toBe("trade accept");
		expect(
			describeReplay({ method: "POST", path: "/api/commerce/cart/checkout" })
		).toBe("shop purchase");
		expect(
			describeReplay({ method: "POST", path: "/api/forum/threads/t1/comments" })
		).toBe("forum reply");
		expect(describeReplay(undefined)).toBe("saved action");
	});
});

const ticketsPath = "/api/casino/lottery/l1/tickets";
const tickets = (key: string, start: number): ApiAttempt => ({
	key,
	once: true,
	req: { body: { amount: 1, start }, method: "POST", path: ticketsPath },
	userId: "user-a",
	vars: { amount: 1, start },
});

/** Press the button: the mutation runs and settles as `answer` says. */
function press(
	client: QueryClient,
	made: ApiAttempt,
	answer: () => Promise<unknown>
) {
	return new MutationObserver<unknown, Error, ApiAttempt>(client, {
		mutationFn: answer,
		mutationKey: apiMutationKey(),
		retry: false,
	})
		.mutate(made)
		.catch(() => undefined);
}

const never = () => new Promise<unknown>(() => undefined);

describe("a purchase cut off by a closed app (#2469)", () => {
	const store = (client: QueryClient) => ({
		clientState: JSON.parse(
			JSON.stringify(
				dehydrate(client, { shouldDehydrateMutation: shouldPersistMutation })
			)
		) as ReturnType<typeof dehydrate>,
	});

	test("asks again with the same key after the restart and tells the result", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		onlineManager.setOnline(true);
		const before = new QueryClient();
		press(before, tickets("key-1", 7), never);
		// Not marked `once`: nothing to report later.
		press(before, attempt("user-a", "key-2"), never);
		await new Promise((resolve) => setTimeout(resolve, 5));
		const stored = store(before);
		expect(stored.clientState.mutations).toHaveLength(1);

		const after = new QueryClient();
		const sent: string[] = [];
		registerMutationReplay(after, {
			currentUserId: () => Promise.resolve("user-a"),
			send: (_req, key) => {
				sent.push(key);
				return Promise.resolve({ ok: true });
			},
		});
		hydrate(after, resumeInFlight(stored).clientState);
		await after.resumePausedMutations();
		expect(sent).toEqual(["key-1"]);
		const seen: ReplayOutcome[] = [];
		onReplayOutcome((outcome) => seen.push(outcome))();
		expect(seen.map(replayCopy)).toEqual([
			"Your lottery ticket purchase went through.",
		]);
	});

	test("a used item says what it gave, other answers stay short", async () => {
		const outcomeOf = async (path: string) => {
			onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
			const restored = await restoredClient({
				...attempt("user-a"),
				once: true,
				req: { method: "POST", path },
			});
			restored.wire("user-a", undefined, {
				consumed: true,
				message: "Your red packet held $5.00.",
			});
			onlineManager.setOnline(true);
			await restored.after.resumePausedMutations();
			const seen: ReplayOutcome[] = [];
			onReplayOutcome((outcome) => seen.push(outcome))();
			return seen.map(replayCopy);
		};
		expect(await outcomeOf("/api/inventory/items/i1/use")).toEqual([
			"Your item use went through. Your red packet held $5.00.",
		]);
		expect(await outcomeOf("/api/inventory/items/i1/sell")).toEqual([
			"Your item sale went through.",
		]);
	});

	test("is not sent again once the server forgot its key, and says so", async () => {
		onReplayOutcome(() => undefined)(); // drain the earlier tests' outcomes
		onlineManager.setOnline(true);
		const client = new QueryClient();
		press(client, tickets("key-1", 7), never);
		await new Promise((resolve) => setTimeout(resolve, 5));
		const nextDay = Date.now() + 24 * 60 * 60 * 1000;
		const after = new QueryClient();
		const sent: string[] = [];
		registerMutationReplay(after, {
			currentUserId: () => Promise.resolve("user-a"),
			send: (_req, key) => {
				sent.push(key);
				return Promise.resolve({ ok: true });
			},
		});
		hydrate(after, resumeInFlight(store(client), nextDay).clientState);
		await after.resumePausedMutations().catch(() => undefined);
		expect(sent).toEqual([]);
		const seen: ReplayOutcome[] = [];
		onReplayOutcome((outcome) => seen.push(outcome))();
		expect(seen.map(replayCopy)).toEqual([
			"Couldn't confirm your lottery ticket purchase. Check if it went through before you try again.",
		]);
	});

	test("no answer again is not called a failure; an old success is one", async () => {
		const outcomeOf = async (error: Error) => {
			const restored = await restoredClient(tickets("key-1", 7));
			restored.wire("user-a", error);
			onlineManager.setOnline(true);
			await restored.after.resumePausedMutations().catch(() => undefined);
			const seen: ReplayOutcome[] = [];
			onReplayOutcome((outcome) => seen.push(outcome))();
			return seen.map(replayCopy);
		};
		expect(await outcomeOf(new TypeError("Network request failed"))).toEqual([
			"Couldn't confirm your lottery ticket purchase. Check if it went through before you try again.",
		]);
		expect(
			await outcomeOf(
				new ApiError(409, "IDEMPOTENT_REPLAY_UNAVAILABLE", "Already done")
			)
		).toEqual(["Your lottery ticket purchase went through."]);
	});
});

describe("the same button pressed again (#2470)", () => {
	const find = (client: QueryClient, now?: number) =>
		findUnconfirmed(client, ticketsPath, "user-a", now)?.key ?? null;

	test("repeats the attempt while nobody knows if it counted", async () => {
		onlineManager.setOnline(true);
		const client = new QueryClient();
		expect(find(client)).toBeNull();
		press(client, tickets("under-way", 7), never);
		await new Promise((resolve) => setTimeout(resolve, 5));
		expect(find(client)).toBe("under-way");
		await press(client, tickets("timeout", 7), () =>
			Promise.reject(new RequestTimeoutError(20_000))
		);
		expect(find(client)).toBe("timeout");
		// Another account, another lottery, or much later: a new purchase.
		expect(findUnconfirmed(client, ticketsPath, "user-b")).toBeNull();
		expect(findUnconfirmed(client, "/api/x", "user-a")).toBeNull();
		expect(find(client, Date.now() + 60 * 60 * 1000)).toBeNull();
	});

	test("an answer, good or bad, makes the next press a new one", async () => {
		onlineManager.setOnline(true);
		const client = new QueryClient();
		await press(client, tickets("bought", 7), () => Promise.resolve({}));
		expect(find(client)).toBeNull();
		await press(client, tickets("refused", 7), () =>
			Promise.reject(new ApiError(400, "NO_COINS", "Not enough lucky coins"))
		);
		expect(find(client)).toBeNull();
	});

	test("only the same request may use the key", () => {
		const { req } = tickets("a", 7);
		expect(sameRequest(req, tickets("b", 7).req)).toBe(true);
		expect(sameRequest(req, tickets("b", 8).req)).toBe(false);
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
