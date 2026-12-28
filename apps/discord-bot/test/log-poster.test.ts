// Posting to a log channel while Discord does not answer (src/guild-logs.ts,
// #4209): tried again, and never shown twice.
import { expect, test } from "bun:test";

import { createPoster } from "../src/guild-logs";
import { fakeDiscord, MEMBERS } from "./guild-fixtures";

function poster(statuses: number[]) {
	const discord = fakeDiscord(() => ({
		json: { id: "200000000000000001" },
		status: statuses.shift() ?? 200,
	}));
	const waits: number[] = [];
	const logs: string[] = [];
	const post = createPoster(
		discord.send,
		(line) => logs.push(line),
		(ms) => {
			waits.push(ms);
			return Promise.resolve();
		}
	);
	return {
		logs,
		nonces: () => discord.calls.map((c) => (c.body as { nonce: string }).nonce),
		send: () => post("member log", MEMBERS, { embeds: [] }),
		waits,
	};
}

test("no answer, then an answer: posted, each try with the same nonce", async () => {
	const p = poster([0, 503, 200]);
	expect(await p.send()).toBe("200000000000000001");
	expect(p.waits).toEqual([1000, 3000]);
	expect(p.nonces()).toHaveLength(3);
	expect(new Set(p.nonces()).size).toBe(1);
	expect(p.nonces()[0]?.length).toBe(25);
	expect(p.logs).toEqual([]);
	await p.send();
	expect(new Set(p.nonces()).size).toBe(2);
});

test("a refusal is not tried again; an outage ends with one warning", async () => {
	const refused = poster([403]);
	expect(await refused.send()).toBeNull();
	expect(refused.nonces()).toHaveLength(1);
	const down = poster([502, 502, 502]);
	expect(await down.send()).toBeNull();
	expect(down.nonces()).toHaveLength(3);
	expect(down.logs).toHaveLength(1);
});
