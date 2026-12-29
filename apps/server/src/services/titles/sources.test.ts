// The number behind every daily title on prepared data: what counts, what
// does not (the same player twice, yourself, another day, deleted things,
// bought XP, AFK time), the minimum, ties and banned players.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

await import("../../services");
const { dayStart } = await import("./periods");
const { dailyScores } = await import("./scores");
const t = await import("./testing");

/** The day that is ranked, and the moments around it. */
const DAY = "2026-11-30";
const NOW = new Date("2026-12-01T00:02:00.000Z");
const at = (hour: number, minute = 0) =>
	new Date(dayStart(DAY).getTime() + (hour * 60 + minute) * 60_000);
const DAY_BEFORE = new Date("2026-11-29T23:59:59.999Z");
const DAY_AFTER = new Date("2026-12-01T00:00:00.000Z");
const TEN = Array.from({ length: 10 }, (_, i) => i);

const board = async (titleId: Parameters<typeof dailyScores>[0]) =>
	(await dailyScores(titleId, DAY, NOW)).map((row) => [
		row.userId,
		row.value,
		row.qualified,
	]);

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("Gift Giver", () => {
	test("counts different players gifted; an alt, yourself and other days do not add up", async () => {
		const [a, b, c, d, r1, r2, r3] = await t.makePlayers(7);
		// a: three different players, the third at 12:00.
		await t.gift(a, r1, at(10));
		await t.gift(a, r2, at(11));
		await t.gift(a, r3, at(12));
		// b: ten gifts to the same player count once.
		await Promise.all(TEN.map((i) => t.gift(b, r1, at(13, i))));
		// c: gifts to themselves and things bought for themselves count for nothing.
		await t.gift(c, c, at(9));
		await t.purchase(c, at(9, 30));
		// d: three different players too, but got there first (09:00).
		await t.gift(d, r1, at(7));
		await t.gift(d, r2, at(8));
		await t.gift(d, r3, at(9));
		await t.gift(d, r3, at(20));
		// Outside the UTC day: the last moment before and the first after.
		await t.gift(a, b, DAY_BEFORE);
		await t.gift(a, c, DAY_AFTER);

		const rows = await dailyScores("gift-giver", DAY, NOW);
		expect(rows.map((r) => [r.userId, r.value, r.qualified])).toEqual([
			[d.id, 3, true],
			[a.id, 3, true],
			[b.id, 1, false],
		]);
		// When they reached it: the first gift to their LAST new player.
		expect(rows[0]?.reachedAt?.toISOString()).toBe(at(9).toISOString());
		expect(rows[1]?.reachedAt?.toISOString()).toBe(at(12).toISOString());
	});

	test("item gifts, giveaway prizes and Polar gift cards count; staff grants do not (#1106)", async () => {
		const [a, b, c, r1, r2, r3] = await t.makePlayers(6);
		// a: a shop gift, a basket egg and a gift card: three players.
		await t.gift(a, r1, at(10));
		await t.itemGift(a, r2, at(11));
		await t.giftCard(a, r3, at(12));
		// The shop gift's own gift row is the same pair: it counts once.
		await t.itemGift(a, r1, at(10), { via: "shop" });
		// b: a staff grant is no gift; a giveaway prize is.
		await t.itemGift(b, r1, at(9), { kind: "staff-grant", via: "staff" });
		await t.itemGift(b, r2, at(9), { kind: "giveaway", via: "giveaway" });
		// c: a card for themselves, a refunded card, an egg to themselves.
		await t.giftCard(c, null, at(9));
		await t.giftCard(c, r1, at(9), "refunded");
		await t.itemGift(c, c, at(9));
		// Another day.
		await t.itemGift(c, r2, DAY_AFTER);
		await t.giftCard(c, r3, DAY_BEFORE);

		expect(await board("gift-giver")).toEqual([
			[a.id, 3, true],
			[b.id, 1, false],
		]);
	});

	test("a supply order counts on the day it arrives, not when it is ordered", async () => {
		const [a, b, c, r1, r2] = await t.makePlayers(5);
		// a: ordered the day before, arrived today. Its feed row is the same gift.
		await t.supplyGift(a, r1, DAY_BEFORE, at(10));
		await t.itemGift(a, r1, at(10), { via: "supply" });
		await t.supplyGift(a, r2, DAY_BEFORE, at(11));
		// b: ordered today and cancelled, and one that arrives tomorrow.
		await t.supplyGift(b, r1, at(9), null);
		await t.supplyGift(b, r2, at(9), DAY_AFTER);
		// c: an order for themselves.
		await t.supplyGift(c, c, DAY_BEFORE, at(12));

		expect(await board("gift-giver")).toEqual([[a.id, 2, false]]);
	});
});

describe("Fast Learner and Clock Puncher (counted per day, no moment)", () => {
	test("XP earned in game only; a tie goes to the lower user id; below 5,000 does not qualify", async () => {
		const [first, second, buyer, small] = await t.makePlayers(4);
		await t.xpDay(second, DAY, 6000);
		await t.xpDay(first, DAY, 6000);
		// 50,000 XP from packs, 100 earned in game.
		await t.xpDay(buyer, DAY, 100, 50_100);
		await t.xpDay(small, DAY, 4999);
		await t.xpDay(small, "2026-11-29", 90_000);
		expect(await board("fast-learner")).toEqual([
			[first.id, 6000, true],
			[second.id, 6000, true],
			[small.id, 4999, false],
			[buyer.id, 100, false],
		]);
	});

	test("time on a team, AFK included; spectating does not count; two hours to qualify", async () => {
		const [player, idler, watcher] = await t.makePlayers(3);
		await t.playDay(player, DAY, { blu: 3600, red: 3600 });
		await t.playDay(idler, DAY, { afk: 9000, blu: 5000, red: 5000 });
		await t.playDay(watcher, DAY, { spectator: 40_000 });
		expect(await board("clock-puncher")).toEqual([
			[idler.id, 10_000, true],
			[player.id, 7200, true],
		]);
	});
});

describe("Contract Killer and Task Master", () => {
	test("completions of the day; banned players are left out", async () => {
		const [cheat, siteBanned, honest, slow] = await t.makePlayers(4);
		await Promise.all(
			[1, 2, 3, 4, 5].flatMap((hour) => [
				t.contractDone(cheat, at(hour)),
				t.contractDone(siteBanned, at(hour)),
			])
		);
		await Promise.all(
			[6, 7, 8].map((hour) => t.contractDone(honest, at(hour)))
		);
		await t.contractDone(slow, at(9));
		await t.contractDone(slow, DAY_AFTER);
		await t.banBySteam(cheat);
		await t.banOnSite(siteBanned);
		expect(await board("contract-killer")).toEqual([
			[honest.id, 3, true],
			[slow.id, 1, false],
		]);
	});

	test("challenges: the same count goes to whoever finished first", async () => {
		const [late, early] = await t.makePlayers(2);
		await Promise.all(
			[10, 11, 12].flatMap((hour) => [
				t.challengeDone(late, at(hour)),
				t.challengeDone(early, at(hour - 5)),
			])
		);
		expect(await board("task-master")).toEqual([
			[early.id, 3, true],
			[late.id, 3, true],
		]);
	});
});

describe("Arms Dealer and Coin Shark", () => {
	test("sales count per different buyer, so trading with one alt wins nothing", async () => {
		const [dealer, washer, alt, b1, b2, b3] = await t.makePlayers(6);
		await t.marketSale(dealer, b1, at(1));
		await t.marketSale(dealer, b2, at(2));
		await t.marketSale(dealer, b3, at(3));
		await Promise.all(TEN.map((i) => t.marketSale(washer, alt, at(4, i))));
		expect(await board("arms-dealer")).toEqual([
			[dealer.id, 3, true],
			[washer.id, 1, false],
		]);
	});

	test("coinflips count per different opponent beaten, as host or as joiner", async () => {
		const [shark, farmer, alt, o1, o2] = await t.makePlayers(5);
		await t.coinflipWon(shark, o1, at(1), true);
		await t.coinflipWon(shark, o2, at(2), false);
		await t.coinflipWon(shark, alt, at(3), true);
		// Lost flips count for the winner, not for the shark.
		await t.coinflipWon(o1, shark, at(4));
		await Promise.all(
			TEN.map((i) => t.coinflipWon(farmer, alt, at(5, i), i % 2 === 0))
		);
		expect(await board("coin-shark")).toEqual([
			[shark.id, 3, true],
			[o1.id, 1, false],
			[farmer.id, 1, false],
		]);
	});
});

describe("Crowd Pleaser and Helping Hand", () => {
	test("likes on your posts per different player; not your own, not on deleted, system or guild-only posts or on replies", async () => {
		const [author, other, l1, l2, l3, l4, l5] = await t.makePlayers(7);
		const first = await t.post(author);
		const second = await t.post(author);
		const deleted = await t.post(other, { deleted: 1 });
		const system = await t.post(other, { kind: "system" });
		const inside = await t.post(other, { guildOnly: true });
		const reply = await t.post(other, { postId: first });
		const likers = [l1, l2, l3, l4, l5];
		await Promise.all(
			likers.flatMap((liker, i) => [
				t.likePost(first, liker, at(1, i)),
				// The same player liking a second post is still one player.
				t.likePost(second, liker, at(2, i)),
				t.likePost(deleted, liker, at(3, i)),
				t.likePost(system, liker, at(3, 30 + i)),
				t.likePost(inside, liker, at(3, 40 + i)),
				t.likePost(reply, liker, at(3, 50 + i)),
			])
		);
		await t.likePost(first, author, at(4));
		const live = await t.post(other);
		await t.likePost(live, l1, at(5));
		await t.likePost(live, l2, DAY_AFTER);
		expect(await board("crowd-pleaser")).toEqual([
			[author.id, 5, true],
			[other.id, 1, false],
		]);
	});

	test("likes on your forum replies per different player", async () => {
		const [helper, other, l1, l2, l3] = await t.makePlayers(5);
		const answer = await t.reply(helper);
		const gone = await t.reply(other, { deleted: 2 });
		await Promise.all(
			[l1, l2, l3].flatMap((liker, i) => [
				t.likeReply(answer, liker, at(6, i)),
				t.likeReply(gone, liker, at(7, i)),
			])
		);
		await t.likeReply(answer, helper, at(8));
		expect(await board("helping-hand")).toEqual([[helper.id, 3, true]]);
	});
});

describe("who is in a race at all", () => {
	test("a number without a site profile is not a candidate", async () => {
		const [known] = await t.makePlayers(1);
		const ghost = { ...known, steamId: "76561198499999999" };
		await t.xpDay(ghost, DAY, 99_000);
		await t.xpDay(known, DAY, 7000);
		expect(await board("fast-learner")).toEqual([[known.id, 7000, true]]);
	});
});
