// /api/titles through the real app: today's holders, the running races with
// the viewer's own place, the privacy rule, a profile's titles and the home
// page band. The staff revoke is in titles-revoke.routes.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { PlayerTitles } from "@hype/contracts/titles";
import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import {
	addDays,
	awardDay,
	awardWeek,
	call,
	card,
	dayStart,
	fresh,
	gifted,
	LAST_WEEK,
	MONDAY,
	NOW,
	pageFor,
	signIn,
	TODAY,
	t,
	titleRefOf,
	YESTERDAY,
} from "./titles.harness";

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
	fresh();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("GET /api/titles", () => {
	test("signed out: every title, pending before the award, then held with the number in words", async () => {
		const holder = await signIn();
		await gifted(holder, 4, YESTERDAY);
		const before = await pageFor();
		expect(before.viewer).toBeNull();
		expect(before.day).toBe(TODAY);
		expect(before.week).toBe(MONDAY);
		expect(before.movesAt).toBe(dayStart(addDays(TODAY, 1)).toISOString());
		expect(before.weekMovesAt).toBe(dayStart(addDays(MONDAY, 7)).toISOString());
		expect(before.daily.map((c) => c.id)).toEqual([
			"gift-giver",
			"fast-learner",
			"clock-puncher",
			"contract-killer",
			"task-master",
			"arms-dealer",
			"coin-shark",
			"crowd-pleaser",
			"helping-hand",
		]);
		expect(before.regions.map((c) => c.region)).toEqual([
			"sea",
			"eu",
			"na",
			"sa",
			"oce",
			"asia",
			"mea",
		]);
		expect(before.daily.every((c) => c.state === "pending")).toBe(true);
		expect(before.daily.every((c) => c.me === null)).toBe(true);

		await awardDay(TODAY, NOW);
		const page = await pageFor();
		const gift = card(page, "gift-giver");
		expect(gift.state).toBe("held");
		expect(gift.holder?.player?.steamId).toBe(holder.steamId);
		expect(gift.holder?.text).toBe("gifted 4 players");
		expect(gift.holder?.value).toBe(4);
		expect(gift.name).toBe("Secret Saxton");
		expect(gift.start).toBe("Gift another player to get on the board.");
		expect(gift.minimumText).toBe("3 players");
		expect(gift.boostPct).toBe(0);
		expect(card(page, "coin-shark").state).toBe("resting");
		expect(card(page, "coin-shark").holder).toBeNull();
	});

	test("the running race: top three of today, and the viewer's own number and place", async () => {
		const me = await signIn();
		const [first, second, third, fourth] = await t.makePlayers(4);
		await gifted(first, 6, TODAY, 1);
		await gifted(second, 5, TODAY, 1);
		await gifted(third, 4, TODAY, 1);
		await gifted(fourth, 3, TODAY, 1);
		await gifted(me, 2, TODAY, 1);
		const page = await pageFor(me);
		const gift = card(page, "gift-giver");
		expect(
			gift.race.map((r) => [r.place, r.player?.steamId, r.text, r.qualified])
		).toEqual([
			[1, first.steamId, "6 players", true],
			[2, second.steamId, "5 players", true],
			[3, third.steamId, "4 players", true],
		]);
		expect(gift.me).toEqual({
			eligible: true,
			place: 5,
			qualified: false,
			text: "2 players",
			value: 2,
		});
		// Nothing counted in a race yet: no place, zero.
		expect(card(page, "coin-shark").me).toEqual({
			eligible: true,
			place: null,
			qualified: false,
			text: "0 players",
			value: 0,
		});
		expect(page.viewer).toEqual({
			player: expect.objectContaining({ steamId: me.steamId }),
			region: null,
			staff: false,
		});
		// Signed out: the same race, no own row.
		expect(card(await pageFor(), "gift-giver").me).toBeNull();
	});

	test("a holder and a player in the race are named without colour codes", async () => {
		const player = await signIn("user", { name: "<#ef8141>Zebra" });
		await gifted(player, 4, YESTERDAY);
		await gifted(player, 4, TODAY, 1);
		await awardDay(TODAY, NOW);
		fresh();
		const gift = card(await pageFor(), "gift-giver");
		expect(gift.holder?.player?.name).toBe("Zebra");
		expect(gift.race[0]?.player?.name).toBe("Zebra");
	});

	test("region owners: the holder with the boost, this week's race, and only your own region's place", async () => {
		const owner = await signIn("user", { country: "SG" });
		const me = await signIn("user", { country: "MY" });
		const german = await signIn("user", { country: "DE" });
		await t.xpDay(owner, LAST_WEEK[2] ?? "", 60_000);
		await t.playDay(owner, LAST_WEEK[2] ?? "", { red: 5 * 3600 });
		await awardWeek(MONDAY, NOW);
		// This week so far.
		await t.xpDay(me, MONDAY, 9000);
		await t.xpDay(german, MONDAY, 4000);
		fresh();

		const page = await pageFor(me);
		const sea = card(page, "region-owner:sea");
		expect(sea.state).toBe("held");
		expect(sea.label).toBe("Owner of Southeast Asia");
		expect(sea.name).toBe("SEA Owner");
		expect(sea.boostPct).toBe(15);
		expect(sea.holder?.player?.steamId).toBe(owner.steamId);
		expect(sea.holder?.text).toBe("earned 60,000 XP in game");
		expect(
			sea.race.map((r) => [r.player?.steamId, r.text, r.qualified])
		).toEqual([[me.steamId, "9,000 XP", false]]);
		expect(sea.me?.place).toBe(1);
		expect(sea.me?.qualified).toBe(false);
		// Another region's race is not theirs.
		const eu = card(page, "region-owner:eu");
		expect(eu.race[0]?.player?.steamId).toBe(german.steamId);
		expect(eu.me).toBeNull();
		expect(eu.state).toBe("resting");
		expect(page.viewer).toEqual({
			player: expect.objectContaining({ steamId: me.steamId }),
			region: "sea",
			staff: false,
		});
	});

	test("who has held a title the most, and how often (#1432)", async () => {
		const [often, once] = await t.makePlayers(2);
		expect(card(await pageFor(), "gift-giver").mostHeld).toBeNull();
		await gifted(often, 3, addDays(TODAY, -4));
		await gifted(often, 3, addDays(TODAY, -3));
		await gifted(once, 3, YESTERDAY);
		await awardDay(addDays(TODAY, -3), NOW);
		await awardDay(addDays(TODAY, -2), NOW);
		await awardDay(TODAY, NOW);
		fresh();
		const gift = card(await pageFor(), "gift-giver");
		expect(gift.holder?.player?.steamId).toBe(once.steamId);
		expect(gift.mostHeld?.times).toBe(2);
		expect(gift.mostHeld?.player?.steamId).toBe(often.steamId);
	});
});

describe("privacy", () => {
	test("a private profile holds the title and the chip, but is not named on the page or the home band", async () => {
		const hidden = await signIn("user", { settings: { privateProfile: true } });
		const open = await signIn();
		await gifted(hidden, 4, YESTERDAY);
		await t.xpDay(open, YESTERDAY, 8000);
		await gifted(hidden, 3, TODAY, 1);
		await awardDay(TODAY, NOW);

		const page = await pageFor(open);
		const gift = card(page, "gift-giver");
		expect(gift.state).toBe("held");
		expect(gift.holder?.player).toBeNull();
		expect(gift.holder?.text).toBe("gifted 4 players");
		expect(gift.race[0]?.player).toBeNull();
		expect(gift.race[0]?.text).toBe("3 players");
		expect(gift.mostHeld).toEqual({ player: null, times: 1 });
		expect(JSON.stringify(page)).not.toContain(hidden.steamId);
		// Their own page names them in their own row, nowhere else.
		const own = await pageFor(hidden);
		expect(own.viewer?.player?.steamId).toBe(hidden.steamId);
		expect(card(own, "gift-giver").race[0]?.player).toBeNull();

		const home = (await (await call("GET", "/api/core/home", open)).json()) as {
			titles: { id: string; player: { steamId: string }; text: string }[];
		};
		expect(home.titles).toEqual([
			{
				id: "fast-learner",
				player: expect.objectContaining({ steamId: open.steamId }),
				text: "earned 8,000 XP in game",
			},
		]);
		// Held, not worn: no chip beside the name either way (#945).
		expect(titleRefOf(hidden.id)).toBeNull();

		const theirs = async (as?: { cookie: string }) =>
			(await (
				await call("GET", `/api/titles/players/${hidden.steamId}`, as)
			).json()) as PlayerTitles;
		const nothing = { current: [], history: [], maniac: [] };
		expect(await theirs(open)).toEqual(nothing);
		expect(await theirs()).toEqual(nothing);
		expect((await theirs(hidden)).current.map((c) => c.id)).toEqual([
			"gift-giver",
		]);
		expect((await theirs(await signIn("mod"))).current).toHaveLength(1);
	});
});

describe("GET /api/titles/players/:steamId", () => {
	test("held now, and how often each was held before", async () => {
		const player = await signIn();
		await gifted(player, 3, YESTERDAY);
		await gifted(player, 3, addDays(TODAY, -4));
		await t.playDay(player, YESTERDAY, { red: 9000 });
		await awardDay(addDays(TODAY, -3), NOW);
		await awardDay(TODAY, NOW);
		const res = await call("GET", `/api/titles/players/${player.steamId}`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as PlayerTitles;
		expect(body.current.map((c) => [c.id, c.text, c.until])).toEqual([
			[
				"gift-giver",
				"gifted 3 players",
				dayStart(addDays(TODAY, 1)).toISOString(),
			],
			[
				"clock-puncher",
				"played 2 h 30 min",
				dayStart(addDays(TODAY, 1)).toISOString(),
			],
		]);
		expect(body.history).toEqual([
			{ id: "gift-giver", lastDay: TODAY, name: "Secret Saxton", times: 2 },
			{ id: "clock-puncher", lastDay: TODAY, name: "Lives in Spawn", times: 1 },
		]);
	});

	test("unknown player 404, malformed id 400", async () => {
		expect(
			(await call("GET", "/api/titles/players/76561198499999998")).status
		).toBe(404);
		expect((await call("GET", "/api/titles/players/abc")).status).toBe(400);
	});
});
