// Backend API of the Discord bot (/api/discord/bot/*): token gate, leaderboards
// and rank cards by name, through the real app and a test database. The
// privacy rules of the link routes are in discord-bot-privacy.test.ts.
import { describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import {
	bootBotApi,
	ID,
	NOT_FOUND,
	OLD_TOKEN,
	sha256,
	TOKEN,
	TOKEN_HASHES,
} from "./test-helpers";
import { botTokenWarning, parseBotTokenHashes } from "./token";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { call, discordLink, steamIds } = await bootBotApi();

describe("token gate", () => {
	test("no token, a wrong token and a session cookie are all refused", async () => {
		for (const path of [
			"/leaderboards/overall",
			"/players?q=Alpha",
			"/link",
			"/link/sharing",
		]) {
			for (const token of [
				null,
				"x".repeat(40),
				"nonsense",
				sha256(TOKEN),
				"",
			]) {
				// biome-ignore lint/performance/noAwaitInLoops: sequential by design
				const res = await call(path, { discordId: ID.bravo, token });
				expect(res.status).toBe(401);
				expect(res.body.player).toBeUndefined();
			}
		}
		const del = await call("/link", {
			discordId: ID.alpha,
			method: "DELETE",
			token: "x".repeat(40),
		});
		expect(del.status).toBe(401);
		// A write without a Bearer header stops one step earlier, at the origin
		// check that guards every /api route.
		const bare = await call("/link", {
			discordId: ID.alpha,
			method: "DELETE",
			token: null,
		});
		expect(bare.status).toBe(403);
		expect(bare.body.error?.code).toBe("CSRF");
		const put = await call("/link/sharing", {
			body: { shared: true },
			discordId: ID.alpha,
			method: "PUT",
			token: "x".repeat(40),
		});
		expect(put.status).toBe(401);
		// A browser (cookie, no trusted Origin) never gets as far as the token check.
		const browser = await call("/link", {
			cookie: "hype.session_token=x",
			discordId: ID.alpha,
			method: "DELETE",
		});
		expect(browser.status).toBe(403);
		// Nothing was removed or changed.
		const link = await discordLink(ID.alpha);
		expect(link).not.toBeNull();
		expect(link?.shareRank).toBeUndefined();
	});

	test("the current and the previous token both work during a rotation", async () => {
		expect((await call("/leaderboards/overall")).status).toBe(200);
		expect(
			(await call("/leaderboards/overall", { token: OLD_TOKEN })).status
		).toBe(200);
	});

	test("configured hashes: usable ones are kept, a malformed entry is counted and never echoed", () => {
		const good = sha256(TOKEN);
		const upper = sha256(OLD_TOKEN).toUpperCase();
		expect(parseBotTokenHashes(undefined)).toEqual({ hashes: [], ignored: 0 });
		expect(parseBotTokenHashes(" , ")).toEqual({ hashes: [], ignored: 0 });
		expect(parseBotTokenHashes(`${good}, ${upper},`)).toEqual({
			hashes: [good, upper],
			ignored: 0,
		});
		// What this test file runs with: two usable hashes and one that is not.
		expect(parseBotTokenHashes(TOKEN_HASHES)).toEqual({
			hashes: [good, upper],
			ignored: 1,
		});
		const withTypo = parseBotTokenHashes(`${good},${good.slice(1)},nonsense`);
		expect(withTypo).toEqual({ hashes: [good], ignored: 2 });

		expect(botTokenWarning(parseBotTokenHashes(good))).toBeNull();
		const warning = botTokenWarning(withTypo);
		expect(warning).toEqual({
			accepted: 1,
			action: "discord.bot.token_hash_ignored",
			ignored: 2,
		});
		expect(JSON.stringify(warning)).not.toContain("nonsense");
		expect(JSON.stringify(warning)).not.toContain(good.slice(1));
		// Only a typo: the bot is off, and the warning says why.
		expect(botTokenWarning(parseBotTokenHashes("nonsense"))).toEqual({
			accepted: 0,
			action: "discord.bot.token_hash_ignored",
			ignored: 1,
		});
	});
});

describe("leaderboards", () => {
	test("overall lists players by score with level, XP and KDR", async () => {
		const res = await call("/leaderboards/overall");
		expect(res.body.board).toBe("overall");
		const rows = res.body.rows ?? [];
		const names = rows.map((r) => r.name);
		expect(names.indexOf("Alpha")).toBeLessThan(names.indexOf("Bravo"));
		const [first] = rows;
		expect(first?.rank).toBe(1);
		expect(first?.score).toBe(9000);
		expect(first?.kdr).toBe(2.5);
		expect(typeof first?.level).toBe("number");
	});

	test("countries and dodgeball answer; an unknown board is a 400", async () => {
		const countries = await call("/leaderboards/countries");
		expect(countries.status).toBe(200);
		expect(Array.isArray(countries.body.rows)).toBe(true);
		expect((await call("/leaderboards/dodgeball")).status).toBe(200);
		expect((await call("/leaderboards/admin")).status).toBe(400);
	});
});

describe("players", () => {
	test("a player is found by name and by SteamID, with the website's rank", async () => {
		const byName = await call("/players?q=Alpha");
		expect(byName.body.status).toBe("ok");
		expect(byName.body.player?.name).toBe("Alpha");
		expect(byName.body.player?.rank.overall).toBe(1);
		expect(byName.body.player?.rank.total).toBeGreaterThanOrEqual(3);
		expect(byName.body.player?.kdr).toBe(2.5);
		expect(byName.body.player?.country?.code).toBe("SG");

		const bySteam = await call(`/players?q=${steamIds.Bravo}`);
		expect(bySteam.body.player?.name).toBe("Bravo");
		expect(bySteam.body.player?.rank.overall).toBe(3);
		// Country and region ranks are the website profile's own counts.
		expect(bySteam.body.player?.rank.country).toBe(3);
		expect(bySteam.body.player?.rank.region).toEqual({
			name: "Southeast Asia",
			rank: 3,
		});

		expect((await call("/players?q=nobody-here")).body).toEqual(NOT_FOUND);
		expect((await call("/players?q=")).status).toBe(400);
		expect((await call(`/players?q=${"a".repeat(65)}`)).status).toBe(400);
	});

	test("a name is found as the site shows it: no colour codes, case or accents", async () => {
		const { ProfileModel } = await import("@hype/db");
		const names = [
			{ name: "<#ef8141>Quill", score: 30 },
			{ name: "<#ef8141>Quillon", score: 90 },
			{ name: "Renée", score: 20 },
			{ name: "RENEE", private: true, score: 80 },
		];
		const made = names.map((p, i) => ({
			name: p.name,
			score: p.score,
			settings: { privateProfile: p.private ?? false },
			steamId: String(76_561_198_300_000_900n + BigInt(i)),
			userId: `6540000000000000000000${10 + i}`,
		}));
		await ProfileModel.create(made);
		try {
			const nameOf = async (q: string) =>
				(await call(`/players?q=${encodeURIComponent(q)}`)).body.player?.name;
			expect(await nameOf("Quill")).toBe("<#ef8141>Quill");
			expect(await nameOf("quill")).toBe("<#ef8141>Quill");
			expect(await nameOf("renee")).toBe("Renée");
			expect(await nameOf("alpha")).toBe("Alpha");
			expect(await nameOf("Quil")).toBeUndefined();
		} finally {
			await ProfileModel.deleteMany({
				steamId: { $in: made.map((p) => p.steamId) },
			});
		}
	});

	test("a lookup by name does not depend on the sharing setting of a Discord link", async () => {
		// Alpha is linked with sharing off: the name is public on the website anyway.
		expect((await discordLink(ID.alpha))?.shareRank).toBeUndefined();
		expect((await call("/players?q=Alpha")).body.status).toBe("ok");
	});

	test("a query with Mongo operators is only ever a name", async () => {
		const res = await call(`/players?q=${encodeURIComponent('{"$ne":null}')}`);
		expect(res.body.status).toBe("not_found");
		const arr = await call("/players?q[$ne]=x");
		expect([400, 200]).toContain(arr.status);
		expect(arr.body.player ?? null).toBeNull();
	});
});
