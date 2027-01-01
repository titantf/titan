/// <reference types="bun" />
// Without a connection an action has to fail, not to wait without a word for
// the connection to come back (#6670).
import { afterEach, expect, test } from "bun:test";
import { onlineManager } from "@tanstack/react-query";

import { createQueryClient } from "@/components/providers";

/** Lets a mutation that runs at once come to its end. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

afterEach(() => onlineManager.setOnline(true));

test("an action without a connection runs and fails at once", async () => {
	onlineManager.setOnline(false);
	const client = createQueryClient();
	let tries = 0;
	const action = client.getMutationCache().build(client, {
		// The toast of a failed action is not under test here.
		meta: { silent: true },
		mutationFn: () => {
			tries += 1;
			return Promise.reject(new TypeError("Failed to fetch"));
		},
	});
	action.execute(undefined).catch(() => undefined);
	await settle();
	expect(tries).toBe(1);
	expect(action.state).toMatchObject({ isPaused: false, status: "error" });
	client.clear();
});

test("a read without a connection still waits for it", async () => {
	onlineManager.setOnline(false);
	const client = createQueryClient();
	let reads = 0;
	const answer = client.fetchQuery({
		queryFn: () => {
			reads += 1;
			return Promise.resolve("read");
		},
		queryKey: ["a-read"],
	});
	await settle();
	expect(reads).toBe(0);
	onlineManager.setOnline(true);
	// The client is not mounted here, so the query hears of it from the test.
	client.getQueryCache().onOnline();
	expect(await answer).toBe("read");
	client.clear();
});
