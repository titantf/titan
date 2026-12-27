import { expect, test } from "bun:test";
import { sleep } from "bun";

import { warmStart } from "./warm-start";

const never = () => new Promise<void>(() => undefined);

test("the start waits for every load", async () => {
	const done: string[] = [];
	const load = (name: string, ms: number) => async () => {
		await sleep(ms);
		done.push(name);
	};
	await warmStart({ emotes: load("emotes", 1), table: load("table", 20) });
	expect(done).toEqual(["emotes", "table"]);
});

test("a failed load does not stop the start, and the others still finish", async () => {
	let read = false;
	await warmStart({
		broken: () => Promise.reject(new Error("no database")),
		table: async () => {
			await sleep(5);
			read = true;
		},
	});
	expect(read).toBe(true);
});

test("a load that hangs holds the start back for the limit only", async () => {
	const started = performance.now();
	await warmStart({ stuck: never }, 30);
	expect(performance.now() - started).toBeLessThan(1000);
});
