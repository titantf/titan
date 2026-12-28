// The guild season board (#1207): GET /api/guilds ranks by this season's
// score (members' season XP plus the guild's weekly scores of the season at
// SEASON_POINT_XP each), not lifetime XP, which stays as ?board=all. A new
// season starts every guild at 0.
import { describe, expect, test } from "bun:test";

import {
	call,
	clearCache,
	createGuild,
	db,
	makeUser,
	registerGuildTestDb,
	type TestUser,
} from "./guilds-test-kit";

const { SEASON_POINT_XP } = await import("@hype/contracts/guilds-rules");
const { WEEK_MS, weekStart } = await import("@hype/contracts/guilds-week");
const { ensureSeasons } = await import(
	"../services/progression/seasons/seasons"
);
const { refreshStaleGuilds } = await import("../services/guilds/stats");
const { GuildModel, GuildWeekScoreModel, SeasonPlayerModel } = db;

registerGuildTestDb();

const DAY = 86_400_000;

const seasonXp = (u: TestUser, season: number, xp: number) =>
	SeasonPlayerModel.create({ season, steamId: u.steamId, userId: u.id, xp });

const weekRow = (guildId: string, startMs: number, score: number) =>
	GuildWeekScoreModel.create({
		counted: 1,
		guildId,
		members: [],
		score,
		weekStart: new Date(startMs),
	});

interface Row {
	position: number | null;
	score: number;
	season: number | null;
	seasonPoints: number;
	seasonScore: number;
	seasonXp: number;
	tag: string;
}

async function board(query = ""): Promise<Row[]> {
	clearCache("guilds:");
	const res = await call("GET", `/?limit=100${query}`, null);
	expect(res.status).toBe(200);
	return ((await res.json()) as { items: Row[] }).items;
}

async function currentSeason() {
	const { season } = await ensureSeasons(new Date());
	if (!season) {
		throw new Error("no season");
	}
	return season;
}

describe("season board", () => {
	test("ranks by this season's XP plus weekly scores, lifetime stays as all time", async () => {
		const season = await currentSeason();
		const n = season.number;
		const veteran = await makeUser({ score: 50_000_000 });
		const rookie = await makeUser({ score: 1000 });
		const old = await createGuild(veteran);
		const fresh = await createGuild(rookie);
		await Promise.all([
			seasonXp(veteran, n, 1000),
			// Another season's XP never counts.
			seasonXp(veteran, n + 1, 9_000_000),
			seasonXp(rookie, n, 5000),
		]);
		// One weekly score in the season, one from before it.
		const inSeason = weekStart(season.startsAt.getTime()) + WEEK_MS;
		await weekRow(old.id, inSeason, 3);
		await weekRow(old.id, inSeason - 10 * WEEK_MS, 50);
		await refreshStaleGuilds(500);

		const rows = await board();
		const o = rows.find((r) => r.tag === old.tag);
		const f = rows.find((r) => r.tag === fresh.tag);
		expect(o).toMatchObject({
			score: 50_000_000,
			season: n,
			seasonPoints: 3,
			seasonScore: 1000 + 3 * SEASON_POINT_XP,
			seasonXp: 1000,
		});
		expect(f).toMatchObject({ seasonPoints: 0, seasonScore: 5000 });
		expect(f?.position ?? 99).toBeLessThan(o?.position ?? 0);

		const all = await board("&board=all");
		const allOld = all.find((r) => r.tag === old.tag);
		const allFresh = all.find((r) => r.tag === fresh.tag);
		expect(allOld?.position ?? 99).toBeLessThan(allFresh?.position ?? 0);

		// The guild page's place is the season place too.
		const detail = (await (
			await call("GET", `/${fresh.tag}`, null)
		).json()) as { guild: { position: number } };
		expect(detail.guild.position).toBe(f?.position ?? -1);
	});

	test("a week over the end of a season counts for the season it ends in", async () => {
		const season = await currentSeason();
		const guild = await createGuild(await makeUser());
		await weekRow(guild.id, weekStart(season.startsAt.getTime() - 1), 5);
		await weekRow(guild.id, weekStart(season.endsAt.getTime() - 1), 40);
		await refreshStaleGuilds(500);
		const row = (await board()).find((r) => r.tag === guild.tag);
		expect(row?.seasonPoints).toBe(5);
	});

	test("a new season starts every guild at 0", async () => {
		const season = await currentSeason();
		const owner = await makeUser();
		const guild = await createGuild(owner);
		// Last season's numbers, and the freshest totals (so the batch of one
		// below refreshes another guild and only the reset touches this one).
		await GuildModel.updateOne(
			{ _id: guild.id },
			{
				$set: {
					seasonNumber: season.number + 7,
					seasonPoints: 4,
					seasonScore: 777_000,
					seasonXp: 773_000,
					statsAt: new Date(Date.now() + DAY),
				},
			}
		);
		await refreshStaleGuilds(1);
		const row = await GuildModel.findById(guild.id).lean();
		expect(row).toMatchObject({
			seasonNumber: season.number,
			seasonPoints: 0,
			seasonScore: 0,
			seasonXp: 0,
		});
	});
});
