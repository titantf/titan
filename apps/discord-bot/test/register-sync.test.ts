// One command list only: a command in both the global list and a server list
// shows twice in that server. Runs against an in-memory Discord, plus the REST
// client against a fake fetch. Nothing is sent to Discord.
import { describe, expect, test } from "bun:test";

import { createDiscordApi } from "../src/discord-rest";
import {
	checkCommands,
	type DiscordApi,
	DiscordApiError,
	syncCommands,
} from "../src/register-sync";

const APP = "1579168657454530781";
const DEV = "1580491768405958668";
const LIVE = "774245035615977473";
const OTHER = "300000000000000001";
const COMMANDS = ["leaderboard", "rank", "link", "unlink", "sharing"].map(
	(name) => ({ description: name, name })
);
const NAMES = COMMANDS.map((c) => c.name);
const GUILD_COMMANDS_PATH = /\/guilds\/(\d+)\/commands$/;
const AFTER_PARAM = /after=(\d+)/;

/** In-memory Discord: one global list, one list per server, servers the app may not read. */
function fakeDiscord(state: {
	global: string[];
	guilds: Record<string, string[]>;
	member: string[];
	noAccess?: string[];
}) {
	const calls: string[] = [];
	const asCommands = (names: string[]) => names.map((name) => ({ name }));
	const guildOf = (path: string) => path.match(GUILD_COMMANDS_PATH)?.[1];
	const api: DiscordApi = {
		get(path) {
			calls.push(`GET ${path}`);
			if (path.startsWith("/users/@me/guilds")) {
				const after = path.match(AFTER_PARAM)?.[1] ?? "0";
				return Promise.resolve(
					state.member
						.filter((id) => BigInt(id) > BigInt(after))
						.map((id) => ({ id }))
				);
			}
			const g = guildOf(path);
			if (g) {
				if (state.noAccess?.includes(g)) {
					return Promise.reject(
						new DiscordApiError(403, 50_001, "Missing Access")
					);
				}
				return Promise.resolve(asCommands(state.guilds[g] ?? []));
			}
			return Promise.resolve(asCommands(state.global));
		},
		put(path, body) {
			calls.push(`PUT ${path}`);
			const list = (body as { name: string }[]).map((c) => c.name);
			const g = guildOf(path);
			if (g) {
				state.guilds[g] = list;
			} else {
				state.global = list;
			}
			return Promise.resolve(asCommands(list));
		},
	};
	return { api, calls, state };
}

/** Every server where a command is in both lists. */
function shownTwice(state: {
	global: string[];
	guilds: Record<string, string[]>;
}) {
	return Object.entries(state.guilds).filter(([, list]) =>
		list.some((n) => state.global.includes(n))
	);
}

describe("syncCommands, global", () => {
	test("registers globally and empties the server copy that doubled every command", async () => {
		// The state found on 10 Dec 2026: global list plus a copy in the dev server.
		const d = fakeDiscord({
			global: NAMES,
			guilds: { [DEV]: NAMES },
			member: [DEV],
		});
		const result = await syncCommands(
			d.api,
			{ appId: APP, clearGlobal: false, guildId: undefined },
			COMMANDS
		);
		expect(result).toEqual({
			cleared: [{ count: 5, list: `server ${DEV}` }],
			ok: true,
			registered: NAMES,
			scope: "global",
			skipped: 0,
		});
		expect(d.state.guilds[DEV]).toEqual([]);
		expect(d.state.global).toEqual(NAMES);
		expect(shownTwice(d.state)).toEqual([]);
	});

	test("skips servers it may not read and leaves empty server lists alone", async () => {
		const d = fakeDiscord({
			global: [],
			guilds: { [OTHER]: [] },
			member: [LIVE, OTHER],
			noAccess: [LIVE],
		});
		const result = await syncCommands(
			d.api,
			{ appId: APP, clearGlobal: false, guildId: undefined },
			COMMANDS
		);
		expect(result).toMatchObject({ cleared: [], ok: true, skipped: 1 });
		expect(d.calls.filter((c) => c.startsWith("PUT"))).toEqual([
			`PUT /applications/${APP}/commands`,
		]);
	});

	test("pages through more than 200 servers", async () => {
		const member = Array.from({ length: 450 }, (_, i) =>
			(BigInt(OTHER) + BigInt(i)).toString()
		);
		const last = member.at(-1) as string;
		const d = fakeDiscord({ global: [], guilds: { [last]: ["rank"] }, member });
		// The fake answers every page in full; cut pages to 200 like Discord does.
		const { get } = d.api;
		d.api.get = async (path) => {
			const r = await get(path);
			return path.startsWith("/users/@me/guilds")
				? (r as unknown[]).slice(0, 200)
				: r;
		};
		const result = await syncCommands(
			d.api,
			{ appId: APP, clearGlobal: false, guildId: undefined },
			COMMANDS
		);
		expect(result).toMatchObject({ cleared: [{ list: `server ${last}` }] });
		expect(
			d.calls.filter((c) => c.startsWith("GET /users/@me/guilds"))
		).toHaveLength(3);
	});

	test("an error other than no access stops the run", async () => {
		const d = fakeDiscord({ global: [], guilds: {}, member: [DEV] });
		const { get } = d.api;
		d.api.get = (path) =>
			path.includes("/guilds/")
				? Promise.reject(new DiscordApiError(500, 0, "boom"))
				: get(path);
		await expect(
			syncCommands(
				d.api,
				{ appId: APP, clearGlobal: false, guildId: undefined },
				COMMANDS
			)
		).rejects.toThrow("boom");
	});
});

describe("syncCommands, one server", () => {
	test("refuses while the global list holds commands and changes nothing", async () => {
		const d = fakeDiscord({ global: NAMES, guilds: {}, member: [DEV] });
		const result = await syncCommands(
			d.api,
			{ appId: APP, clearGlobal: false, guildId: DEV },
			COMMANDS
		);
		expect(result.ok).toBe(false);
		expect(!result.ok && result.error).toContain("show every command twice");
		expect(d.calls.some((c) => c.startsWith("PUT"))).toBe(false);
		expect(d.state.guilds[DEV]).toBeUndefined();
	});

	test("--clear-global empties the global list, then registers in the server", async () => {
		const d = fakeDiscord({ global: NAMES, guilds: {}, member: [DEV] });
		const result = await syncCommands(
			d.api,
			{ appId: APP, clearGlobal: true, guildId: DEV },
			COMMANDS
		);
		expect(result).toMatchObject({
			cleared: [{ count: 5, list: "global" }],
			ok: true,
			scope: `server ${DEV}`,
		});
		expect(d.state.global).toEqual([]);
		expect(d.state.guilds[DEV]).toEqual(NAMES);
		expect(d.calls.filter((c) => c.startsWith("PUT"))).toEqual([
			`PUT /applications/${APP}/commands`,
			`PUT /applications/${APP}/guilds/${DEV}/commands`,
		]);
	});

	test("with an empty global list it simply registers in the server", async () => {
		const d = fakeDiscord({ global: [], guilds: {}, member: [DEV] });
		const result = await syncCommands(
			d.api,
			{ appId: APP, clearGlobal: false, guildId: DEV },
			COMMANDS
		);
		expect(result).toMatchObject({ cleared: [], ok: true });
		expect(shownTwice(d.state)).toEqual([]);
	});
});

describe("checkCommands", () => {
	test("names the server where a command shows twice, and changes nothing", async () => {
		const d = fakeDiscord({
			global: NAMES,
			guilds: { [DEV]: NAMES, [OTHER]: [] },
			member: [LIVE, DEV, OTHER],
			noAccess: [LIVE],
		});
		const report = await checkCommands(d.api, APP);
		expect(report).toEqual({
			doubled: [{ guildId: DEV, names: NAMES }],
			global: NAMES,
			guilds: [{ guildId: DEV, names: NAMES }],
			skipped: 1,
		});
		expect(d.calls.some((c) => c.startsWith("PUT"))).toBe(false);
	});
});

describe("createDiscordApi", () => {
	const json = (status: number, body: unknown) =>
		new Response(JSON.stringify(body), { status });

	test("a client secret becomes a bearer token; the secret goes only to the token endpoint", async () => {
		const seen: { auth: string; url: string }[] = [];
		const fetchImpl = (url: string, init?: RequestInit) => {
			seen.push({
				auth: new Headers(init?.headers).get("Authorization") ?? "",
				url,
			});
			return Promise.resolve(
				url.endsWith("/oauth2/token")
					? json(200, { access_token: "bearer-abc" })
					: json(200, [])
			);
		};
		const api = await createDiscordApi(
			{ kind: "client", secret: "s3cret" },
			APP,
			fetchImpl
		);
		await api.get(`/applications/${APP}/commands`);
		expect(seen[0]?.url).toBe("https://discord.com/api/v10/oauth2/token");
		expect(seen[0]?.auth).toBe(`Basic ${btoa(`${APP}:s3cret`)}`);
		expect(seen[1]?.auth).toBe("Bearer bearer-abc");
	});

	test("an error page that is not JSON is waited out or named, not a parse error", async () => {
		const statuses = [429, 502];
		const waits: number[] = [];
		const api = await createDiscordApi(
			{ kind: "bot", token: "tok-123" },
			APP,
			() =>
				Promise.resolve(
					new Response("<html>Bad gateway</html>", {
						status: statuses.shift() ?? 200,
					})
				),
			(ms) => {
				waits.push(ms);
				return Promise.resolve();
			}
		);
		const err: unknown = await api
			.put(`/applications/${APP}/commands`, [])
			.catch((e: unknown) => e);
		expect(waits).toEqual([1000]);
		expect(err).toBeInstanceOf(DiscordApiError);
		expect((err as DiscordApiError).message).toContain(
			`Discord answered 502 on PUT /applications/${APP}/commands`
		);
	});

	test("waits out a 429, and an error names neither token nor secret", async () => {
		let n = 0;
		const waits: number[] = [];
		const fetchImpl = () => {
			n += 1;
			if (n === 1) {
				return Promise.resolve(json(429, { retry_after: 0.25 }));
			}
			return Promise.resolve(
				json(403, { code: 50_001, message: "Missing Access" })
			);
		};
		const api = await createDiscordApi(
			{ kind: "bot", token: "tok-123" },
			APP,
			fetchImpl,
			(ms) => {
				waits.push(ms);
				return Promise.resolve();
			}
		);
		const err: unknown = await api
			.get(`/applications/${APP}/commands`)
			.catch((e: unknown) => e);
		expect(waits).toEqual([250]);
		expect(err).toBeInstanceOf(DiscordApiError);
		const apiErr = err as DiscordApiError;
		expect(apiErr.code).toBe(50_001);
		expect(apiErr.message).not.toContain("tok-123");
	});
});
