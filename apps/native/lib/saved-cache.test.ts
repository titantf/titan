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
	type PersistedClient,
	persistQueryClientRestore,
} from "@tanstack/react-query-persist-client";

import {
	type ApiAttempt,
	apiMutationKey,
	onReplayOutcome,
	registerMutationReplay,
	replayCopy,
	shouldPersistMutation,
} from "./mutations";
import { readCache, writeCache } from "./saved-cache";

const HOUR = 60 * 60 * 1000;
const LIFE = { buster: "1.0.1", maxAge: 24 * HOUR };

const reply: ApiAttempt = {
	key: "key-1",
	once: true,
	req: {
		body: { content: "see you there" },
		method: "POST",
		path: "/api/forum/threads/t1/comments",
	},
	userId: "user-a",
	vars: null,
};

/** The cache of a phone on which `reply` was written offline just now. */
async function savedOffline(version: string): Promise<string> {
	onlineManager.setOnline(false);
	const client = new QueryClient();
	client.setQueryData(["api", "/api/forum/threads"], { items: [] });
	new MutationObserver<unknown, Error, ApiAttempt>(client, {
		mutationFn: () => Promise.resolve("never runs offline"),
		mutationKey: apiMutationKey(),
	})
		.mutate(reply)
		.catch(() => undefined);
	await Promise.resolve();
	return writeCache({
		buster: version,
		clientState: dehydrate(client, {
			shouldDehydrateMutation: shouldPersistMutation,
		}),
		timestamp: Date.now(),
	});
}

/** Opens the app again `later` ms after: what it sends, says and still shows. */
async function openAgain(text: string, later: number) {
	onReplayOutcome(() => undefined)(); // drain earlier outcomes
	const client = new QueryClient();
	const sent: string[] = [];
	const kept: string[] = [];
	registerMutationReplay(client, {
		currentUserId: () => Promise.resolve("user-a"),
		keepText: (req) => {
			kept.push((req.body as { content: string }).content);
			return Promise.resolve(true);
		},
		send: (_req, key) => {
			sent.push(key);
			return Promise.resolve({ ok: true });
		},
	});
	const opened = readCache(text, LIFE, Date.now() + later);
	let removed = false;
	await persistQueryClientRestore({
		...LIFE,
		persister: {
			persistClient: () => undefined,
			removeClient: () => {
				removed = true;
			},
			// The library compares with the real clock.
			restoreClient: () => ({
				...opened,
				timestamp: opened.timestamp - later,
			}),
		},
		queryClient: client,
	});
	onlineManager.setOnline(true);
	await client.resumePausedMutations().catch(() => undefined);
	const said: string[] = [];
	onReplayOutcome((outcome) => said.push(replayCopy(outcome)))();
	const queries = client.getQueryCache().getAll().length;
	return { kept, queries, removed, said, sent };
}

describe("actions that wait for a connection", () => {
	test("are sent with the data still there when the app opens soon again", async () => {
		const result = await openAgain(await savedOffline("1.0.1"), HOUR);
		expect(result.sent).toEqual(["key-1"]);
		expect(result.queries).toBe(1);
	});

	test("are sent after an update of the app, which drops the data", async () => {
		const result = await openAgain(await savedOffline("1.0.0"), HOUR);
		expect(result.removed).toBe(false);
		expect(result.sent).toEqual(["key-1"]);
		expect(result.said).toEqual(["Your forum reply went through."]);
		expect(result.queries).toBe(0);
	});

	test("are told to the player, with the text kept, after more than a day", async () => {
		const result = await openAgain(await savedOffline("1.0.1"), 25 * HOUR);
		expect(result.sent).toEqual([]);
		expect(result.kept).toEqual(["see you there"]);
		expect(result.said).toEqual([
			"Your forum reply failed and your text is saved: It waited more than a day for a connection, so it was not sent",
		]);
		expect(result.queries).toBe(0);
	});

	test("an old cache without them is left for the library to remove", () => {
		const old: PersistedClient = {
			buster: "1.0.0",
			clientState: { mutations: [], queries: [] },
			timestamp: 1,
		};
		expect(readCache(JSON.stringify(old), LIFE)).toEqual(old);
	});
});

describe("a cache longer than Android can read back", () => {
	test("leaves out what was loaded longest ago, never an action", async () => {
		const saved = JSON.parse(await savedOffline("1.0.1")) as PersistedClient;
		const client = new QueryClient();
		for (const [name, updatedAt] of [
			["old", 1000],
			["new", 3000],
			["middle", 2000],
		] as const) {
			client.setQueryData(["api", name], "x".repeat(1000), { updatedAt });
		}
		saved.clientState.queries = dehydrate(client).queries;
		const text = writeCache(saved, 3500);
		expect(text.length).toBeLessThanOrEqual(3500);
		const { clientState } = JSON.parse(text) as PersistedClient;
		expect(clientState.mutations).toHaveLength(1);
		const names = clientState.queries.map((query) => query.queryKey[1]);
		expect(names).toEqual(["new", "middle"]);
		const back = new QueryClient();
		hydrate(back, clientState);
		expect(back.getQueryData(["api", "new"])).toBe("x".repeat(1000));
	});
});
