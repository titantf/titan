// The honeypot's memory (src/honeypot.ts, #4207): a burst of messages is one
// ban, and a member who was unbanned and writes again is banned again. The rest
// is in starboard.test.ts.
import { expect, test } from "bun:test";

import { createHoneypot } from "../src/honeypot";
import { fakeDiscord, GUILD, HONEYPOT, MOD, USER } from "./guild-fixtures";

/** A honeypot on a server where only MOD, its owner, is staff. */
function setup(now: () => number) {
	const discord = fakeDiscord((call) =>
		call.method === "GET"
			? { json: { owner_id: MOD, roles: [] }, status: 200 }
			: { status: 204 }
	);
	const honeypot = createHoneypot({
		channelId: HONEYPOT,
		guildId: GUILD,
		log: () => undefined,
		logChannelId: null,
		now,
		post: () => Promise.resolve(null),
		send: discord.send,
	});
	const write = (id: string, type?: number) =>
		honeypot.onEvent("MESSAGE_CREATE", {
			author: { id: USER, username: "spam" },
			channel_id: HONEYPOT,
			guild_id: GUILD,
			id,
			member: { roles: [] },
			type,
		});
	const count = (method: string) =>
		discord.calls.filter((c) => c.method === method).length;
	return { count, honeypot, write };
}

test("a burst is banned once; a member who comes back is banned again", async () => {
	let time = Date.parse("2026-12-28T12:00:00Z");
	const { count, honeypot, write } = setup(() => time);

	write("200000000000000001");
	write("200000000000000002");
	write("200000000000000003");
	await honeypot.settled();
	expect(count("PUT")).toBe(1);
	expect(count("DELETE")).toBe(3);

	time += 11 * 60_000;
	write("200000000000000004");
	await honeypot.settled();
	expect(count("PUT")).toBe(2);
});

test("a join or boost notice bans nobody; a reply does", async () => {
	const { count, honeypot, write } = setup(() => 0);
	// Joined, boosted, reached a boost level.
	for (const type of [7, 8, 9]) {
		write(`20000000000000001${type}`, type);
	}
	await honeypot.settled();
	expect(count("PUT")).toBe(0);
	expect(count("DELETE")).toBe(0);

	write("200000000000000020", 19);
	await honeypot.settled();
	expect(count("PUT")).toBe(1);
});
