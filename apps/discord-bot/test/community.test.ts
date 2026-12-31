// The presence service's community server parts, against a fake backend and a
// fake Discord: their settings, the role sync and the activity count.
import { describe, expect, test } from "bun:test";

import { createActivityCounter, SLOT_MS } from "../src/activity";
import { communityConfig, createCommunity } from "../src/community";
import { createRoleSync } from "../src/role-sync";

const GUILD = "900000000000000001";
const BOT_TOKEN = "fake-bot-token-never-logged";
const role = (n: number) => `80000000000000000${n}`;
const user = (n: number) => `10000000000000000${n}`;
/** Anything that looks like a Discord id. */
const AN_ID = /\d{15}/;
/** The fake server's role names; role 8 is one the sync does not manage. */
const ROLE_NAMES = [
	{ id: role(1), name: "Level 5" },
	{ id: role(2), name: "Titan Plus" },
	{ id: role(8), name: "Moderator" },
];

describe("communityConfig", () => {
	test("is off by default, and needs the server's id when on", () => {
		expect(communityConfig({})).toEqual({ config: null });
		expect(
			communityConfig({ DISCORD_ACTIVITY: "off", DISCORD_ROLE_SYNC: "" })
		).toEqual({ config: null });
		expect(
			communityConfig({
				DISCORD_COMMUNITY_GUILD_ID: ` ${GUILD} `,
				DISCORD_ROLE_SYNC: "ON",
			})
		).toEqual({ config: { activity: false, guildId: GUILD, roles: true } });
		for (const env of [
			{ DISCORD_ROLE_SYNC: "on" },
			{ DISCORD_ACTIVITY: "on", DISCORD_COMMUNITY_GUILD_ID: "titan" },
			{ DISCORD_ACTIVITY: "yes", DISCORD_COMMUNITY_GUILD_ID: GUILD },
		]) {
			expect("problem" in communityConfig(env)).toBe(true);
		}
	});

	test("only the activity part listens to the gateway", () => {
		const deps = {
			backend: { baseUrl: "https://hype.example.com", token: "x".repeat(40) },
			botToken: BOT_TOKEN,
			log: () => undefined,
		};
		const on = { activity: true, guildId: GUILD, roles: true };
		expect(createCommunity(on, deps).onEvent).not.toBeNull();
		expect(
			createCommunity({ ...on, activity: false }, deps).onEvent
		).toBeNull();
	});
});

describe("who joins the server", () => {
	const BACKEND = {
		baseUrl: "https://hype.example.com",
		token: "x".repeat(40),
	};
	function joinSetup(roles: boolean, status = 200) {
		const sent: { body: unknown; path: string }[] = [];
		const logs: string[] = [];
		const community = createCommunity(
			{ activity: false, guildId: GUILD, roles },
			{
				backend: BACKEND,
				botToken: BOT_TOKEN,
				fetch: (input, init) => {
					sent.push({
						body: JSON.parse(String(init?.body)),
						path: new URL(input).pathname,
					});
					return Promise.resolve(Response.json({ enabled: true }, { status }));
				},
				log: (line) => logs.push(line),
			}
		);
		return { join: community.onJoin, logs, sent };
	}
	const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

	test("is passed on once, bots, other servers and other events are not", async () => {
		const { join, logs, sent } = joinSetup(true);
		join("GUILD_MEMBER_ADD", { guild_id: GUILD, user: { id: user(1) } });
		join("GUILD_MEMBER_ADD", {
			guild_id: GUILD,
			user: { bot: true, id: user(2) },
		});
		join("GUILD_MEMBER_ADD", { guild_id: user(9), user: { id: user(3) } });
		join("GUILD_MEMBER_REMOVE", { guild_id: GUILD, user: { id: user(4) } });
		join("GUILD_MEMBER_ADD", null);
		await settled();
		expect(sent).toEqual([
			{ body: { discordId: user(1) }, path: "/api/discord/bot/roles/joined" },
		]);
		expect(logs).toEqual([]);
	});

	test("changes nothing with the roles off, and a failure names no member", async () => {
		const off = joinSetup(false);
		off.join("GUILD_MEMBER_ADD", { guild_id: GUILD, user: { id: user(1) } });
		const down = joinSetup(true, 503);
		down.join("GUILD_MEMBER_ADD", { guild_id: GUILD, user: { id: user(1) } });
		await settled();
		expect(off.sent).toEqual([]);
		expect(down.logs).toEqual([
			"presence: roles: a join was not passed on: backend answered 503",
		]);
	});
});

interface RoleSetup {
	due: unknown;
	/** Managed and other roles each member has in the fake server. */
	members: Record<string, string[]>;
	/** Discord names; a member without one here answers without a user. */
	names?: Record<string, string>;
	/** Status of a Discord call, by "METHOD path"; 200 when it answers null. */
	refuse?: (call: string) => number | null;
}

function roleSetup({ due, members, names, refuse }: RoleSetup) {
	const calls: string[] = [];
	const reports: unknown[] = [];
	const logs: string[] = [];
	const sync = createRoleSync({
		backend: (path, body) => {
			if (path === "/roles/due") {
				return Promise.resolve(due);
			}
			reports.push(body);
			return Promise.resolve({ enabled: true });
		},
		botToken: BOT_TOKEN,
		fetch: (input, init) => {
			const path = new URL(input).pathname
				.replace(`/api/v10/guilds/${GUILD}/members/`, "")
				.replace(`/api/v10/guilds/${GUILD}/`, "");
			const call = `${init?.method} ${path}`;
			calls.push(call);
			expect(new Headers(init?.headers).get("authorization")).toBe(
				`Bot ${BOT_TOKEN}`
			);
			const status = refuse?.(call);
			if (status) {
				return Promise.resolve(Response.json({}, { status }));
			}
			if (path === "roles") {
				return Promise.resolve(Response.json(ROLE_NAMES));
			}
			const id = path.split("/")[0] ?? "";
			const roles = members[id];
			const username = names?.[id];
			if (!roles) {
				return Promise.resolve(Response.json({}, { status: 404 }));
			}
			return Promise.resolve(
				init?.method === "GET"
					? Response.json({
							roles,
							...(username ? { user: { id, username } } : {}),
						})
					: new Response(null, { status: 204 })
			);
		},
		guildId: GUILD,
		log: (line) => logs.push(line),
	});
	return { calls, logs, reports, sync };
}

const dueOf = (...members: [string, string[]][]) => ({
	enabled: true,
	managed: [role(1), role(2), role(3)],
	members: members.map(([discordId, roles]) => ({ discordId, roles })),
});

describe("the role sync", () => {
	test("changes only what differs, and never a role that is not managed", async () => {
		const { calls, logs, reports, sync } = roleSetup({
			due: dueOf(
				[user(1), [role(2), role(9)]],
				[user(2), [role(1)]],
				[user(3), []]
			),
			members: {
				[user(1)]: [role(1), role(8)],
				[user(2)]: [role(1)],
				[user(3)]: [role(3), role(8)],
			},
		});
		await sync.pass();
		expect(calls).toEqual([
			`GET ${user(1)}`,
			`DELETE ${user(1)}/roles/${role(1)}`,
			// The role names, once a round, for the log.
			"GET roles",
			`PUT ${user(1)}/roles/${role(2)}`,
			`GET ${user(2)}`,
			`GET ${user(3)}`,
			`DELETE ${user(3)}/roles/${role(3)}`,
		]);
		expect(reports).toEqual([
			{ discordId: user(1), held: 1, outcome: "ok" },
			{ discordId: user(2), held: 1, outcome: "ok" },
			{ discordId: user(3), held: 0, outcome: "ok" },
		]);
		// Each change by the role's name, never an id.
		expect(logs).toEqual([
			'presence: roles: removed "Level 5"',
			'presence: roles: added "Titan Plus"',
			"presence: roles: removed a managed role",
		]);
		expect(logs.join()).not.toMatch(AN_ID);
	});

	test("a second round changes nothing and logs nothing", async () => {
		const { calls, logs, sync } = roleSetup({
			due: dueOf([user(1), [role(2)]]),
			members: { [user(1)]: [role(2), role(8)] },
		});
		await sync.pass();
		expect(calls).toEqual([`GET ${user(1)}`]);
		expect(logs).toEqual([]);
	});

	test("passes on the member's Discord name, and never logs it", async () => {
		const { logs, reports, sync } = roleSetup({
			due: dueOf([user(1), [role(2)]]),
			members: { [user(1)]: [] },
			names: { [user(1)]: "newname" },
		});
		await sync.pass();
		expect(reports).toEqual([
			{ discordId: user(1), held: 1, outcome: "ok", username: "newname" },
		]);
		expect(logs.join()).not.toContain("newname");
	});

	test("without the role names a change is still logged", async () => {
		const { logs, reports, sync } = roleSetup({
			due: dueOf([user(1), [role(2)]]),
			members: { [user(1)]: [] },
			refuse: (call) => (call === "GET roles" ? 403 : null),
		});
		await sync.pass();
		expect(reports).toEqual([{ discordId: user(1), held: 1, outcome: "ok" }]);
		expect(logs).toEqual(["presence: roles: added a managed role"]);
	});

	test("reports members who are gone and changes Discord refuses", async () => {
		const { logs, reports, sync } = roleSetup({
			due: dueOf([user(1), [role(1)]], [user(2), [role(1)]]),
			members: { [user(2)]: [role(2)] },
			refuse: (call) => (call.includes("/roles/") ? 403 : null),
		});
		await sync.pass();
		await sync.pass();
		expect(reports.slice(0, 2)).toEqual([
			{ discordId: user(1), held: 0, outcome: "absent" },
			{ discordId: user(2), held: 1, outcome: "failed" },
		]);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toContain("Manage Roles");
	});

	test("a rate limit ends the round at once, an outage after three members", async () => {
		const members = Object.fromEntries(
			[1, 2, 3, 4, 5].map((n) => [user(n), []])
		);
		const due = dueOf(
			...[1, 2, 3, 4, 5].map((n): [string, string[]] => [user(n), [role(1)]])
		);
		for (const [status, tried] of [
			[429, 1],
			[503, 3],
		] as const) {
			const { calls, logs, reports, sync } = roleSetup({
				due,
				members,
				refuse: () => status,
			});
			// biome-ignore lint/performance/noAwaitInLoops: one case at a time
			await sync.pass();
			expect(calls).toHaveLength(tried);
			expect(reports).toEqual([]);
			expect(logs).toEqual([
				`presence: roles: waiting: discord answered ${status}`,
			]);
			expect(logs.join()).not.toContain(user(1));
		}
	});

	test("does nothing while the backend has no rules or answers oddly", async () => {
		for (const due of [
			{ enabled: false, managed: [], members: [] },
			null,
			{ ...dueOf(), members: [null, { discordId: "../x", roles: [] }] },
			// No role list is not the same as "no roles": nothing is taken.
			{ ...dueOf(), members: [{ discordId: user(1) }] },
		]) {
			const { calls, reports, sync } = roleSetup({
				due,
				members: { [user(1)]: [role(1)] },
			});
			// biome-ignore lint/performance/noAwaitInLoops: one case at a time
			await sync.pass();
			expect(calls).toEqual([]);
			expect(reports).toEqual([]);
		}
	});
});

const message = (
	channel: number,
	author: number,
	extra: Record<string, unknown> = {}
) => ({
	author: { id: user(author) },
	channel_id: `70000000000000000${channel}`,
	guild_id: GUILD,
	type: 0,
	...extra,
});

function activitySetup(answer: () => unknown = () => ({ enabled: true })) {
	const sent: { slot: number; users: string[] }[] = [];
	const logs: string[] = [];
	let time = 1000 * SLOT_MS;
	const counter = createActivityCounter({
		backend: async (_path, body) => {
			const result = await answer();
			sent.push(body as (typeof sent)[number]);
			return result;
		},
		guildId: GUILD,
		log: (line) => logs.push(line),
		now: () => time,
	});
	return {
		counter,
		later: (slots: number) => {
			time += slots * SLOT_MS;
		},
		logs,
		sent,
		write: (...args: Parameters<typeof message>) =>
			counter.onEvent("MESSAGE_CREATE", message(...args)),
	};
}

describe("the activity count", () => {
	test("sends who wrote in a channel with at least two people, once the slot is over", async () => {
		const { counter, later, sent, write } = activitySetup();
		write(1, 1);
		write(1, 1);
		write(1, 2, { type: 19 });
		write(2, 3);
		write(2, 3);
		await counter.flush();
		expect(sent).toEqual([]);
		later(1);
		await counter.flush();
		await counter.flush();
		expect(sent).toEqual([{ slot: 1000, users: [user(1), user(2)] }]);
	});

	test("at a stop the running slot goes out too, once", async () => {
		const { counter, later, sent, write } = activitySetup();
		write(1, 1);
		write(1, 2);
		await counter.flush(true);
		later(1);
		await counter.flush();
		expect(sent).toEqual([{ slot: 1000, users: [user(1), user(2)] }]);
	});

	test("bots, webhooks, system messages, DMs and other servers do not count", async () => {
		const { counter, later, sent, write } = activitySetup();
		write(1, 1);
		write(1, 2, { author: { bot: true, id: user(2) } });
		write(1, 3, { webhook_id: user(9) });
		write(1, 4, { type: 7 });
		write(1, 5, { guild_id: undefined });
		write(1, 6, { guild_id: user(8) });
		counter.onEvent("TYPING_START", message(1, 7));
		later(1);
		await counter.flush();
		expect(sent).toEqual([]);
	});

	test("keeps a slot the backend did not take for an hour, and logs it once", async () => {
		// A set, so the check below reads the state at call time.
		const outage = new Set(["503"]);
		const { counter, later, logs, sent, write } = activitySetup(() => {
			if (outage.has("503")) {
				throw new Error("backend answered 503");
			}
			return { enabled: true };
		});
		write(1, 1);
		write(1, 2);
		later(5);
		write(1, 1);
		write(1, 2);
		later(1);
		await counter.flush();
		await counter.flush();
		expect(logs).toEqual([
			"presence: activity is waiting: backend answered 503",
		]);
		outage.clear();
		later(8);
		await counter.flush();
		// The first slot is 14 slots old by now and is dropped.
		expect(sent.map((s) => s.slot)).toEqual([1005]);
	});

	test("says once that the backend has no rates", async () => {
		const { counter, later, logs, write } = activitySetup(() => ({
			enabled: false,
		}));
		write(1, 1);
		write(1, 2);
		later(1);
		await counter.flush();
		await counter.flush();
		expect(logs).toEqual([
			"presence: activity is waiting: off in the backend (DISCORD_ACTIVITY_CREDITS)",
		]);
	});
});
