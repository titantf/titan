/// <reference types="bun" />
// A removal and a move sent right after each other: the collection is read
// again when both are saved, not in between (#6075).
import { expect, test } from "bun:test";
import { MutationObserver, QueryClient } from "@tanstack/react-query";

import { readAfterLastChange } from "./collection-reread";

test("the collection is read again after the last queued change", async () => {
	const client = new QueryClient();
	const keys = { mutationKey: ["items", "a"], queryKey: ["collection", "a"] };
	const stale = () => client.getQueryState(keys.queryKey)?.isInvalidated;
	client.setQueryData(keys.queryKey, "order on the screen");

	const change = (mutationFn: () => Promise<void>) =>
		new MutationObserver(client, {
			mutationFn,
			mutationKey: keys.mutationKey,
			onSuccess: () => readAfterLastChange(client, keys),
			scope: { id: "a" },
		}).mutate();
	const removed = Promise.withResolvers<void>();
	const moved = Promise.withResolvers<void>();
	const removal = change(() => removed.promise);
	const move = change(() => moved.promise);

	removed.resolve();
	await removal;
	expect(stale()).toBe(false);
	moved.resolve();
	await move;
	expect(stale()).toBe(true);
	client.clear();
});

test("changes of another collection do not hold it back", async () => {
	const client = new QueryClient();
	const queryKey = ["collection", "a"];
	client.setQueryData(queryKey, "a");
	const other = Promise.withResolvers<void>();
	const waiting = new MutationObserver(client, {
		mutationFn: () => other.promise,
		mutationKey: ["items", "b"],
	}).mutate();
	await new MutationObserver(client, {
		mutationFn: () => Promise.resolve(),
		mutationKey: ["items", "a"],
		onSuccess: () =>
			readAfterLastChange(client, { mutationKey: ["items", "a"], queryKey }),
	}).mutate();
	expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
	other.resolve();
	await waiting;
	client.clear();
});
