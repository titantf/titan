import { afterAll, beforeAll, expect, test } from "bun:test";
import { setTimeout as wait } from "node:timers/promises";
import { MutationObserver, QueryClient } from "@tanstack/react-query";

import { flairChange } from "./flair-change";

const KEY = ["flair", "u1"];
const realDocument = Reflect.get(globalThis, "document");

beforeAll(() => {
	Reflect.set(globalThis, "document", {
		documentElement: {
			removeAttribute: () => undefined,
			setAttribute: () => undefined,
		},
	});
});

afterAll(() => {
	if (realDocument === undefined) {
		Reflect.deleteProperty(globalThis, "document");
	} else {
		Reflect.set(globalThis, "document", realDocument);
	}
});

test("of two quick clicks only the last answer shows", async () => {
	const client = new QueryClient();
	const shown: unknown[] = [];
	client.getQueryCache().subscribe(() => {
		const now = client.getQueryData(KEY);
		if (now !== undefined && now !== shown.at(-1)) {
			shown.push(now);
		}
	});
	const saves: boolean[] = [];
	const change = new MutationObserver(
		client,
		flairChange(client, KEY, async (next) => {
			saves.push(next);
			await wait(5);
			return next;
		})
	);
	await Promise.all([change.mutate(false), change.mutate(true)]);
	expect(saves).toEqual([false, true]);
	expect(shown).toEqual([true]);
	client.clear();
});
