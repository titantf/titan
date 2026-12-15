// Flair: equip only what you own (checked on every equip), refusals write
// nothing, unequip, the player ref builders carry the equipped ids, and the
// ids come with the same batched profile query (no query per row). Season
// items are contract rewards: no request path gives one, a held one is kept.
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { flairListed } from "@hype/contracts/flair-birthday";
import { CHRISTMAS_2026, FLAIR } from "@hype/contracts/flair-catalog";
import { FlairUnlockModel, mongoose, ProfileModel } from "@hype/db";

import { loadAuthors as loadChatAuthors } from "../chat/authors";
import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { loadProfileCards, loadUserCards } from "../core/user-cards";
import { loadAuthors as loadForumAuthors } from "../forum/authors";
import { loadAuthors as loadSocialAuthors } from "../social/authors";
import { playerRef, profilesByUserIds } from "../stats/player-ref";
import { equipFlair, getMyFlair } from "./flair";
import { ownsFlair } from "./ownership";
import { flairRefOf } from "./ref";
import { openSeasonFlair } from "./season";

setupTestDb("flair");

async function player(owned: string[] = []) {
	const userId = await makeUser();
	const steamId = (await profileOf(userId))?.steamId ?? "";
	for (const itemId of owned) {
		// biome-ignore lint/performance/noAwaitInLoops: a few seed rows
		await FlairUnlockModel.create({ itemId, steamId });
	}
	return { steamId, userId };
}

/** Dates around the Christmas 2026 season (1 Dec 2026 to 16 Jan 2027, UTC). */
const BEFORE = new Date(CHRISTMAS_2026.from - 1);
const FIRST = new Date(CHRISTMAS_2026.from);
const DURING = new Date(Date.UTC(2026, 11, 25, 12));
const LAST = new Date(CHRISTMAS_2026.until - 1);
const AFTER = new Date(CHRISTMAS_2026.until);
const SANTA = "hat-santa-2026";

const storedFlair = async (steamId: string) =>
	(
		await ProfileModel.findOne({ steamId }, { flair: 1 }).lean<{
			flair?: Record<string, string>;
		}>()
	)?.flair;

describe("equip", () => {
	test("wears an owned item and keeps one item per kind", async () => {
		const { steamId } = await player([
			"frame-ring",
			"frame-laurel",
			"hat-party",
		]);
		expect(await equipFlair(steamId, "frame", "frame-ring")).toEqual({
			equipped: { frame: "frame-ring" },
		});
		await equipFlair(steamId, "hat", "hat-party");
		expect(await equipFlair(steamId, "frame", "frame-laurel")).toEqual({
			equipped: { frame: "frame-laurel", hat: "hat-party" },
		});
		expect(await storedFlair(steamId)).toEqual({
			frame: "frame-laurel",
			hat: "hat-party",
		});
	});

	test("refuses an item the player does not own and writes nothing", async () => {
		const { steamId } = await player(["frame-ring"]);
		await equipFlair(steamId, "frame", "frame-ring");
		await expect(
			equipFlair(steamId, "frame", "frame-spectrum")
		).rejects.toMatchObject({ code: "FLAIR_NOT_OWNED", status: 403 });
		expect(await storedFlair(steamId)).toEqual({ frame: "frame-ring" });
	});

	test("another player's unlock does not count", async () => {
		await player(["effect-aurora"]);
		const { steamId } = await player();
		expect(await ownsFlair(steamId, "effect-aurora")).toBe(false);
		await expect(
			equipFlair(steamId, "effect", "effect-aurora")
		).rejects.toMatchObject({ code: "FLAIR_NOT_OWNED" });
		expect(await storedFlair(steamId)).toBeUndefined();
	});

	test("unknown ids and items in the wrong slot are refused", async () => {
		const { steamId } = await player(["hat-crown"]);
		await expect(equipFlair(steamId, "hat", "hat-nope")).rejects.toMatchObject({
			code: "FLAIR_NOT_FOUND",
			status: 404,
		});
		await expect(
			equipFlair(steamId, "frame", "hat-crown")
		).rejects.toMatchObject({ code: "FLAIR_WRONG_KIND", status: 400 });
		expect(await storedFlair(steamId)).toBeUndefined();
	});

	test("unequip takes one kind off and needs no ownership", async () => {
		const { steamId } = await player(["banner-dots", "name-mono"]);
		await equipFlair(steamId, "banner", "banner-dots");
		await equipFlair(steamId, "nameStyle", "name-mono");
		expect(await equipFlair(steamId, "banner", null)).toEqual({
			equipped: { nameStyle: "name-mono" },
		});
		// Taking off a kind with nothing on is a no-op.
		expect(await equipFlair(steamId, "effect", null)).toEqual({
			equipped: { nameStyle: "name-mono" },
		});
	});
});

describe("mine", () => {
	test("catalogue, owned ids in catalogue order and the loadout", async () => {
		const { steamId } = await player(["name-glow", "hat-halo", "gone-item"]);
		await equipFlair(steamId, "hat", "hat-halo");
		const mine = await getMyFlair(steamId);
		expect(mine.owned).toEqual(["hat-halo", "name-glow"]);
		expect(mine.equipped).toEqual({ hat: "hat-halo" });
		// The whole catalogue, whatever its size (Designer keeps adding items),
		// minus birthday hats of years still to come and season items while no
		// contract of their season is enabled (none is in this database), and
		// event items, listed to their owners only (this player owns none).
		expect(mine.items).toHaveLength(
			FLAIR.filter((i) => flairListed(i, Date.now()) && !(i.season || i.event))
				.length
		);
		expect(mine.items.some((i) => (i.birthday ?? 0) > 2030)).toBe(false);
		expect(mine.items.find((i) => i.id === "effect-aurora")).toMatchObject({
			kind: "effect",
			priceCents: null,
			quality: "Rare",
			season: null,
			source: { count: 75, kind: "contract" },
		});
		expect(mine.items.find((i) => i.id === "hat-party")).toMatchObject({
			priceCents: 3000,
			source: { cents: 3000, kind: "shop" },
		});
		expect(mine.items.find((i) => i.id === SANTA)).toBeUndefined();
		expect(mine.credits).toBeGreaterThanOrEqual(0);
		expect(mine.progress).toMatchObject({
			battlepassLevel: 0,
			contracts: 0,
			playtimeHours: 0,
		});
	});
});

describe("season items", () => {
	const unlocks = (steamId: string) =>
		FlairUnlockModel.find({ steamId }).lean<
			{ itemId: string; source?: string }[]
		>();

	test("the season is open from its first to its last moment only", () => {
		const open = (now: Date) => openSeasonFlair(now).map((i) => i.id);
		expect(open(BEFORE)).toEqual([]);
		expect(open(FIRST)).toEqual([SANTA]);
		expect(open(LAST)).toEqual([SANTA]);
		expect(open(AFTER)).toEqual([]);
	});

	test("opening your flair or equipping never gives a season item", async () => {
		const { steamId } = await player(["hat-party"]);
		for (const now of [BEFORE, FIRST, DURING, LAST, AFTER]) {
			setSystemTime(now);
			// biome-ignore lint/performance/noAwaitInLoops: one date at a time
			expect((await getMyFlair(steamId)).owned).toEqual(["hat-party"]);
			await expect(equipFlair(steamId, "hat", SANTA)).rejects.toMatchObject({
				code: "FLAIR_NOT_OWNED",
				status: 403,
			});
		}
		setSystemTime();
		const rows = await unlocks(steamId);
		expect(rows.map((r) => r.itemId)).toEqual(["hat-party"]);
		expect(await storedFlair(steamId)).toBeUndefined();
	});

	test("requests at the same moment in the season write nothing", async () => {
		const { steamId } = await player();
		setSystemTime(DURING);
		await Promise.allSettled([
			getMyFlair(steamId),
			getMyFlair(steamId),
			equipFlair(steamId, "hat", SANTA),
		]);
		setSystemTime();
		expect(await unlocks(steamId)).toHaveLength(0);
	});

	test("a held season item is kept and can be worn after the season", async () => {
		const { steamId } = await player([SANTA]);
		setSystemTime(AFTER);
		expect((await getMyFlair(steamId)).owned).toEqual([SANTA]);
		expect(await equipFlair(steamId, "hat", SANTA)).toEqual({
			equipped: { hat: SANTA },
		});
		setSystemTime();
	});

	test("an unlock belongs to one player, and a wrong slot is refused", async () => {
		const a = await player([SANTA]);
		const b = await player();
		expect(await ownsFlair(b.steamId, SANTA)).toBe(false);
		await expect(equipFlair(a.steamId, "frame", SANTA)).rejects.toMatchObject({
			code: "FLAIR_WRONG_KIND",
		});
		expect(await unlocks(b.steamId)).toHaveLength(0);
	});
});

describe("player refs", () => {
	test("flairRefOf keeps known ids of the right kind, null when empty", () => {
		expect(flairRefOf({ flair: { frame: "frame-ring", hat: "x" } })).toEqual({
			frame: "frame-ring",
		});
		expect(flairRefOf({ flair: {} })).toBeNull();
		expect(flairRefOf({})).toBeNull();
		expect(flairRefOf(null)).toBeNull();
	});

	test("every builder returns the equipped ids", async () => {
		const worn = await player(["frame-ember", "plate-grid"]);
		await equipFlair(worn.steamId, "frame", "frame-ember");
		await equipFlair(worn.steamId, "nameplate", "plate-grid");
		const bare = await player();
		const want = { frame: "frame-ember", nameplate: "plate-grid" };
		const wornUser = String(worn.userId);
		const bareUser = String(bare.userId);
		const ids = [wornUser, bareUser];

		const cards = await loadUserCards(ids);
		expect(cards.get(wornUser)?.flair).toEqual(want);
		expect(cards.get(bareUser)?.flair).toBeNull();

		const byProfile = await loadProfileCards([worn.steamId], { by: "steamId" });
		expect(byProfile.get(worn.steamId)?.flair).toEqual(want);

		const chat = await loadChatAuthors([worn.steamId, bare.steamId]);
		expect(chat.get(worn.steamId)?.flair).toEqual(want);
		expect(chat.get(bare.steamId)?.flair).toBeNull();

		const forum = await loadForumAuthors(ids);
		expect(forum.get(wornUser)?.flair).toEqual(want);

		const social = await loadSocialAuthors(ids);
		expect(social.get(wornUser)?.flair).toEqual(want);

		const [row] = await profilesByUserIds([String(worn.userId)]);
		expect(row ? playerRef(row).flair : undefined).toEqual(want);
	});

	test("a stored id that left the catalogue is not served", async () => {
		const { steamId, userId } = await player();
		await ProfileModel.updateOne(
			{ steamId },
			{ $set: { "flair.frame": "frame-retired", "flair.hat": "hat-party" } }
		);
		const cards = await loadUserCards([userId]);
		expect(cards.get(String(userId))?.flair).toEqual({ hat: "hat-party" });
	});
});

describe("no query per row", () => {
	const queries: string[] = [];
	afterEach(() => {
		mongoose.set("debug", false);
		queries.length = 0;
	});

	async function countQueries(run: () => Promise<unknown>) {
		queries.length = 0;
		mongoose.set("debug", (collection: string, method: string) => {
			queries.push(`${collection}.${method}`);
		});
		await run();
		mongoose.set("debug", false);
		return queries.length;
	}

	test("loading 1 or 12 cards with flair costs the same queries", async () => {
		const players: Awaited<ReturnType<typeof player>>[] = [];
		for (let i = 0; i < 12; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential seed
			const p = await player(["frame-ring"]);
			await equipFlair(p.steamId, "frame", "frame-ring");
			players.push(p);
		}
		const ids = players.map((p) => String(p.userId));
		const one = await countQueries(() => loadUserCards(ids.slice(0, 1)));
		const many = await countQueries(() => loadUserCards(ids));
		expect(many).toBe(one);
		const oneChat = await countQueries(() =>
			loadChatAuthors(players.slice(0, 1).map((p) => p.steamId))
		);
		const manyChat = await countQueries(() =>
			loadChatAuthors(players.map((p) => p.steamId))
		);
		expect(manyChat).toBe(oneChat);
		const cards = await loadUserCards(ids);
		expect(
			[...cards.values()].every((c) => c.flair?.frame === "frame-ring")
		).toBe(true);
	});
});
