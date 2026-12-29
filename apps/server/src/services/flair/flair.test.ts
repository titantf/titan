// Flair: equip only what you own (checked on every equip), refusals write
// nothing, unequip, the player ref builders carry the equipped ids, and the
// ids come with the same batched profile query (no query per row). Season
// items are contract rewards: no request path gives one, a held one is kept.
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { flairListed } from "@hype/contracts/flair-birthday";
import {
	CHRISTMAS_2026,
	FLAIR,
	SEASON_FLAIR,
	seasonOpen,
	themeSetIds,
	wearsFlairSet,
} from "@hype/contracts/flair-catalog";
import { FlairUnlockModel, mongoose, ProfileModel } from "@hype/db";

import { loadAuthors as loadChatAuthors } from "../chat/authors";
import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { loadProfileCards, loadUserCards } from "../core/user-cards";
import { loadAuthors as loadForumAuthors } from "../forum/authors";
import { loadAuthors as loadSocialAuthors } from "../social/authors";
import { playerRef, profilesByUserIds } from "../stats/player-ref";
import {
	clearEquippedTitleCache,
	loadEquippedTitleCache,
} from "../titles/equipped";
import { equipFlair, equipFlairSet, getMyFlair } from "./flair";
import { ownsFlair } from "./ownership";
import { flairRefOf, ownFlairRefOf } from "./ref";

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

	test("a theme goes over the player's effect only and comes off to it", async () => {
		const { steamId } = await player([
			"effect-hearts",
			"effect-snow",
			"frame-ring",
			"theme-mvm",
			"theme-vault",
		]);
		await equipFlair(steamId, "effect", "effect-snow");
		await equipFlair(steamId, "frame", "frame-ring");
		const own = { effect: "effect-snow", frame: "frame-ring" };
		expect(await equipFlair(steamId, "theme", "theme-mvm")).toEqual({
			equipped: { ...own, theme: "theme-mvm" },
		});
		// An effect worn now shows on top; off again, the theme's own is back.
		expect(await equipFlair(steamId, "effect", "effect-hearts")).toEqual({
			equipped: {
				effect: "effect-hearts",
				frame: "frame-ring",
				theme: "theme-mvm",
				themeOver: ["effect"],
			},
		});
		expect(await equipFlair(steamId, "effect", null)).toEqual({
			equipped: {
				effect: "effect-hearts",
				frame: "frame-ring",
				theme: "theme-mvm",
			},
		});
		// Another theme starts whole, and a frame is worn next to it (#1850).
		await equipFlair(steamId, "effect", "effect-snow");
		await equipFlair(steamId, "theme", "theme-vault");
		expect(await equipFlair(steamId, "frame", null)).toEqual({
			equipped: { effect: "effect-snow", theme: "theme-vault" },
		});
		await equipFlair(steamId, "theme", null);
		expect(await storedFlair(steamId)).toEqual({ effect: "effect-snow" });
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

describe("a whole set (#1850)", () => {
	const SET = themeSetIds("theme-mvm");
	const worn = {
		banner: "banner-theme-mvm",
		frame: "frame-theme-mvm",
		nameStyle: "name-theme-mvm",
		nameplate: "plate-theme-mvm",
		theme: "theme-mvm",
	};

	test("goes on in one step and comes off in one step", async () => {
		const { steamId } = await player([...SET, "hat-party"]);
		await equipFlair(steamId, "hat", "hat-party");
		const { equipped } = await equipFlairSet(steamId, SET, true);
		expect(equipped).toMatchObject({ ...worn, hat: "hat-party" });
		expect(wearsFlairSet(equipped, SET)).toBe(true);
		expect(await equipFlairSet(steamId, SET, false)).toEqual({
			equipped: { hat: "hat-party" },
		});
	});

	test("pieces of different themes are worn together", async () => {
		const { steamId } = await player([...SET, "frame-theme-vault"]);
		await equipFlairSet(steamId, SET, true);
		const { equipped } = await equipFlair(
			steamId,
			"frame",
			"frame-theme-vault"
		);
		expect(equipped).toMatchObject({ ...worn, frame: "frame-theme-vault" });
		// Off leaves what the player wears instead of a piece.
		expect(await equipFlairSet(steamId, SET, false)).toEqual({
			equipped: { frame: "frame-theme-vault" },
		});
	});

	test("a set with one piece missing changes nothing", async () => {
		const { steamId } = await player([...SET.slice(1), "hat-party"]);
		await equipFlair(steamId, "hat", "hat-party");
		await expect(equipFlairSet(steamId, SET, true)).rejects.toMatchObject({
			code: "FLAIR_NOT_OWNED",
			status: 403,
		});
		await expect(
			equipFlairSet(steamId, ["frame-theme-mvm", "frame-theme-vault"], true)
		).rejects.toMatchObject({ code: "FLAIR_WRONG_KIND", status: 400 });
		await expect(
			equipFlairSet(steamId, ["frame-theme-mvm", "gone-item"], true)
		).rejects.toMatchObject({ code: "FLAIR_NOT_FOUND", status: 404 });
		expect(await storedFlair(steamId)).toEqual({ hat: "hat-party" });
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
		// minus birthday hats of years still to come, season items outside their
		// season, and event items, listed to their owners only (this player owns
		// none).
		const now = Date.now();
		expect(mine.items).toHaveLength(
			FLAIR.filter(
				(i) =>
					flairListed(i, now) && !i.event && (!i.season || seasonOpen(i, now))
			).length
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
		const open = (now: Date) =>
			SEASON_FLAIR.filter((i) => seasonOpen(i, now.getTime())).map((i) => i.id);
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

	test("a site theme is in the player's own ref only (#1784)", () => {
		const siteTheme = "site-mann-co";
		const both = { flair: { hat: "hat-party", siteTheme } };
		expect(flairRefOf(both)).toEqual({ hat: "hat-party" });
		expect(ownFlairRefOf(both)).toEqual({ hat: "hat-party", siteTheme });
		expect(flairRefOf({ flair: { siteTheme } })).toBeNull();
		expect(ownFlairRefOf({ flair: { siteTheme } })).toEqual({ siteTheme });
		expect(ownFlairRefOf({ flair: { siteTheme: "site-nope" } })).toBeNull();
		// Nor does "their own design" say anything without the design (#1947).
		expect(ownFlairRefOf({ flair: { siteTheme: "site-own" } })).toBeNull();
		expect(ownFlairRefOf(null)).toBeNull();
	});

	test("an own design on the website goes to its wearer only (#1947)", () => {
		const colours = {
			button: "#7a4300",
			card: "#ffffff",
			page: "#f4efe4",
			text: "#221a10",
		};
		const siteOwn = {
			id: "65a000000000000000000001",
			look: {
				day: colours,
				motion: "none",
				night: { ...colours, card: "#1d2230", page: "#10131c" },
				scene: { id: "2fort", kind: "ready" },
			},
		};
		const flair = { hat: "hat-party", siteOwn, siteTheme: "site-own" };
		const day = 86_400_000;
		const member = { flair, plusUntil: new Date(Date.now() + day) };
		expect(ownFlairRefOf(member)).toMatchObject({
			siteOwn: { id: siteOwn.id },
			siteTheme: "site-own",
		});
		expect(flairRefOf(member)).toEqual({ hat: "hat-party" });
		// Without Titan+ nobody gets it, its wearer neither.
		const ended = { flair, plusUntil: new Date(Date.now() - day) };
		expect(ownFlairRefOf(ended)).toEqual({ hat: "hat-party" });
	});

	test("the worn Unusual effect comes from the Wardrobe (#1897)", () => {
		const unusual = "unusual-burning-flames";
		const wardrobe = { stance: "stance-2", unusual };
		expect(flairRefOf({ wardrobe })).toEqual({ unusual });
		expect(ownFlairRefOf({ wardrobe })).toEqual({ unusual });
		expect(flairRefOf({ flair: { hat: "hat-party" }, wardrobe })).toEqual({
			hat: "hat-party",
			unusual,
		});
		// Only an effect the Wardrobe has, and only from the Wardrobe.
		expect(flairRefOf({ wardrobe: { unusual: "unusual-nope" } })).toBeNull();
		expect(flairRefOf({ flair: { unusual } })).toBeNull();
	});

	test("every builder returns the equipped ids", async () => {
		const worn = await player(["frame-ember", "plate-grid"]);
		await equipFlair(worn.steamId, "frame", "frame-ember");
		await equipFlair(worn.steamId, "nameplate", "plate-grid");
		const unusual = "unusual-burning-flames";
		await ProfileModel.updateOne(
			{ steamId: worn.steamId },
			{ $set: { "wardrobe.unusual": unusual } }
		);
		const bare = await player();
		const want = { frame: "frame-ember", nameplate: "plate-grid", unusual };
		expect((await getMyFlair(worn.steamId)).equipped).toEqual(want);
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
		// The worn titles are one list for everybody, read again every 30 seconds:
		// a read that falls in one of the counts is not a query per row.
		clearEquippedTitleCache();
		await loadEquippedTitleCache();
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
