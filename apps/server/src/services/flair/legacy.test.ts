// Legacy medals (flair kind `badge`): ownership comes from the Titan 2 roster
// only. A roster entry's own medal is Titan 1 without a join date or Titan 2
// Legacy with its year; a Titan 1 veteran also holds the Titan 2 Legacy medal,
// yearless (#1331). A player not on the roster holds none, a
// stored unlock never grants one, and the year every player reference shows
// is the roster's, written by the server at equip time.
import { afterEach, describe, expect, test } from "bun:test";
import {
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
} from "@hype/contracts/flair-catalog";
import {
	FlairUnlockModel,
	LegacyVeteranModel,
	mongoose,
	ProfileModel,
	UserModel,
} from "@hype/db";

import { loadAuthors as loadChatAuthors } from "../chat/authors";
import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { loadUserCards } from "../core/user-cards";
import { loadAuthors as loadSocialAuthors } from "../social/authors";
import { playerRef, profilesByUserIds } from "../stats/player-ref";
import { equipFlair, getMyFlair } from "./flair";
import { heldLegacyBadge, heldLegacyBadges } from "./legacy";
import { ownedFlairIds, ownsFlair } from "./ownership";

setupTestDb("flair_legacy");

let legacySeq = 1000;

/** A player, on the roster with `joinedAt` (null: no join date) unless `undefined`. */
async function player(joinedAt?: Date | null) {
	const userId = await makeUser();
	const steamId = (await profileOf(userId))?.steamId ?? "";
	if (joinedAt !== undefined) {
		legacySeq += 1;
		await LegacyVeteranModel.create({ joinedAt, legacyId: legacySeq, steamId });
	}
	return { steamId, userId };
}

const JOINED_2020 = new Date("2020-03-04T05:06:07Z");

const storedFlair = async (steamId: string) =>
	(
		await ProfileModel.findOne({ steamId }, { flair: 1 }).lean<{
			flair?: Record<string, unknown>;
		}>()
	)?.flair;

describe("roster lookup", () => {
	test("no join date is the Titan 1 medal, a dated join the Titan 2 Legacy of its year", async () => {
		const original = await player(null);
		const veteran = await player(JOINED_2020);
		const newcomer = await player();
		expect(await heldLegacyBadge(original.steamId)).toEqual({
			id: LEGACY_BADGE_TITAN1,
			year: null,
		});
		expect(await heldLegacyBadge(veteran.steamId)).toEqual({
			id: LEGACY_BADGE_TITAN2,
			year: 2020,
		});
		expect(await heldLegacyBadge(newcomer.steamId)).toBeNull();
		expect(await heldLegacyBadge("")).toBeNull();
	});

	test("a roster entry without a profile still holds its medal (the import may not have run)", async () => {
		await LegacyVeteranModel.create({
			joinedAt: new Date("2019-01-02T00:00:00Z"),
			legacyId: 1,
			steamId: "76561197960265729",
		});
		expect(await heldLegacyBadge("76561197960265729")).toEqual({
			id: LEGACY_BADGE_TITAN2,
			year: 2019,
		});
	});

	test("the roster holds one entry per SteamID", async () => {
		const { steamId } = await player(JOINED_2020);
		await expect(
			LegacyVeteranModel.create({ joinedAt: null, legacyId: 1, steamId })
		).rejects.toMatchObject({ code: 11_000 });
	});
});

describe("ownership", () => {
	test("a Titan 2 Legacy player owns exactly that medal", async () => {
		const { steamId } = await player(JOINED_2020);
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN2)).toBe(true);
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN1)).toBe(false);
	});

	test("a Titan 1 player owns that medal and the Titan 2 Legacy one (#1331)", async () => {
		const { steamId } = await player(null);
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN1)).toBe(true);
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN2)).toBe(true);
		const owned = await ownedFlairIds(steamId);
		expect([...owned.ids].sort()).toEqual(
			[LEGACY_BADGE_TITAN1, LEGACY_BADGE_TITAN2].sort()
		);
		expect(owned.badge).toEqual({ id: LEGACY_BADGE_TITAN1, year: null });
		expect(await heldLegacyBadges(steamId)).toEqual([
			{ id: LEGACY_BADGE_TITAN1, year: null },
			{ id: LEGACY_BADGE_TITAN2, year: null },
		]);
	});

	test("a Titan 3 number gives the Titan 3 medal, next to any older one (#1430)", async () => {
		const [newcomer, veteran] = [await player(), await player(null)];
		await UserModel.collection.insertMany([
			{
				_id: newcomer.userId,
				email: "newcomer@steam.invalid",
				name: "newcomer",
				steamId: newcomer.steamId,
				titan3Number: 1,
			},
			{
				_id: veteran.userId,
				email: "veteran@steam.invalid",
				name: "veteran",
				steamId: veteran.steamId,
				titan3Number: 2,
			},
		]);
		expect(await heldLegacyBadges(newcomer.steamId)).toEqual([
			{ id: LEGACY_BADGE_TITAN3, year: null },
		]);
		expect(await ownsFlair(newcomer.steamId, LEGACY_BADGE_TITAN2)).toBe(false);
		expect(
			await equipFlair(newcomer.steamId, "badge", LEGACY_BADGE_TITAN3)
		).toEqual({ equipped: { badge: LEGACY_BADGE_TITAN3 } });
		const owned = await ownedFlairIds(veteran.steamId);
		expect([...owned.ids].sort()).toEqual([
			LEGACY_BADGE_TITAN1,
			LEGACY_BADGE_TITAN2,
			LEGACY_BADGE_TITAN3,
		]);
		expect(owned.badge?.id).toBe(LEGACY_BADGE_TITAN1);
	});

	test("a player who was not on Titan 2 owns none", async () => {
		const { steamId } = await player();
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN1)).toBe(false);
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN2)).toBe(false);
		const mine = await getMyFlair(steamId);
		expect(mine.owned.filter((id) => id.startsWith("badge-"))).toEqual([]);
		expect(mine.badgeYear).toBeNull();
	});

	test("a stored unlock naming a medal grants nothing", async () => {
		const { steamId } = await player();
		await FlairUnlockModel.create({ itemId: LEGACY_BADGE_TITAN2, steamId });
		await FlairUnlockModel.create({ itemId: LEGACY_BADGE_TITAN1, steamId });
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN2)).toBe(false);
		expect((await ownedFlairIds(steamId)).ids.size).toBe(0);
		await expect(
			equipFlair(steamId, "badge", LEGACY_BADGE_TITAN2)
		).rejects.toMatchObject({ code: "FLAIR_NOT_OWNED", status: 403 });
		expect(await storedFlair(steamId)).toBeUndefined();
	});

	test("another player's roster entry does not count", async () => {
		await player(JOINED_2020);
		const { steamId } = await player();
		expect(await ownsFlair(steamId, LEGACY_BADGE_TITAN2)).toBe(false);
	});

	test("the owned list carries the medal next to the unlocks, with the year", async () => {
		const { steamId } = await player(JOINED_2020);
		await FlairUnlockModel.create({ itemId: "hat-party", steamId });
		const owned = await ownedFlairIds(steamId);
		expect([...owned.ids].sort()).toEqual(
			[LEGACY_BADGE_TITAN2, "hat-party"].sort()
		);
		expect(owned.badge).toEqual({ id: LEGACY_BADGE_TITAN2, year: 2020 });
		const mine = await getMyFlair(steamId);
		expect(mine.owned).toEqual(["hat-party", LEGACY_BADGE_TITAN2]);
		expect(mine.badgeYear).toBe(2020);
	});

	test("the owned list costs the same queries with or without a medal", async () => {
		const veteran = await player(JOINED_2020);
		const newcomer = await player();
		const queries: string[] = [];
		mongoose.set("debug", (collection: string, method: string) => {
			queries.push(`${collection}.${method}`);
		});
		await ownedFlairIds(veteran.steamId);
		const withMedal = queries.splice(0);
		await ownedFlairIds(newcomer.steamId);
		const without = queries.splice(0);
		mongoose.set("debug", false);
		expect(withMedal.sort()).toEqual(
			[
				"flair_unlocks.find",
				"legacy_veterans.findOne",
				"profiles.findOne",
				"store_items.find",
				"user.findOne",
			].sort()
		);
		expect(without.sort()).toEqual(withMedal);
	});
});

describe("equip", () => {
	test("wearing the Titan 2 Legacy medal stores the roster's year", async () => {
		const { steamId } = await player(JOINED_2020);
		expect(await equipFlair(steamId, "badge", LEGACY_BADGE_TITAN2)).toEqual({
			equipped: { badge: LEGACY_BADGE_TITAN2, badgeYear: 2020 },
		});
		expect(await storedFlair(steamId)).toEqual({
			badge: LEGACY_BADGE_TITAN2,
			badgeYear: 2020,
		});
		expect((await getMyFlair(steamId)).equipped).toEqual({
			badge: LEGACY_BADGE_TITAN2,
			badgeYear: 2020,
		});
	});

	test("the Titan 1 medal is worn without a year", async () => {
		const { steamId } = await player(null);
		expect(await equipFlair(steamId, "badge", LEGACY_BADGE_TITAN1)).toEqual({
			equipped: { badge: LEGACY_BADGE_TITAN1 },
		});
		expect(await storedFlair(steamId)).toEqual({ badge: LEGACY_BADGE_TITAN1 });
	});

	test("a Titan 1 player wears the Titan 2 Legacy medal without a year (#1331)", async () => {
		const { steamId } = await player(null);
		expect(await equipFlair(steamId, "badge", LEGACY_BADGE_TITAN2)).toEqual({
			equipped: { badge: LEGACY_BADGE_TITAN2 },
		});
		expect(await storedFlair(steamId)).toEqual({ badge: LEGACY_BADGE_TITAN2 });
	});

	test("the wrong medal is refused and nothing is written", async () => {
		const { steamId } = await player(JOINED_2020);
		await expect(
			equipFlair(steamId, "badge", LEGACY_BADGE_TITAN1)
		).rejects.toMatchObject({ code: "FLAIR_NOT_OWNED", status: 403 });
		expect(await storedFlair(steamId)).toBeUndefined();
	});

	test("a medal goes in the badge slot only", async () => {
		const { steamId } = await player(JOINED_2020);
		await expect(
			equipFlair(steamId, "hat", LEGACY_BADGE_TITAN2)
		).rejects.toMatchObject({ code: "FLAIR_WRONG_KIND", status: 400 });
	});

	test("taking the medal off takes its year with it and keeps the rest", async () => {
		const { steamId } = await player(JOINED_2020);
		await FlairUnlockModel.create({ itemId: "hat-party", steamId });
		await equipFlair(steamId, "hat", "hat-party");
		await equipFlair(steamId, "badge", LEGACY_BADGE_TITAN2);
		expect(await equipFlair(steamId, "badge", null)).toEqual({
			equipped: { hat: "hat-party" },
		});
		expect(await storedFlair(steamId)).toEqual({ hat: "hat-party" });
	});

	test("a year written by hand next to another medal is never served", async () => {
		const { steamId } = await player(null);
		await ProfileModel.updateOne(
			{ steamId },
			{ $set: { "flair.badge": LEGACY_BADGE_TITAN1, "flair.badgeYear": 1999 } }
		);
		expect((await getMyFlair(steamId)).equipped).toEqual({
			badge: LEGACY_BADGE_TITAN1,
		});
	});
});

describe("player refs", () => {
	test("every builder carries the worn medal and its year", async () => {
		const veteran = await player(JOINED_2020);
		await equipFlair(veteran.steamId, "badge", LEGACY_BADGE_TITAN2);
		const original = await player(null);
		await equipFlair(original.steamId, "badge", LEGACY_BADGE_TITAN1);
		const want = { badge: LEGACY_BADGE_TITAN2, badgeYear: 2020 };
		const veteranId = String(veteran.userId);
		const originalId = String(original.userId);
		const ids = [veteranId, originalId];

		const cards = await loadUserCards(ids);
		expect(cards.get(veteranId)?.flair).toEqual(want);
		expect(cards.get(originalId)?.flair).toEqual({
			badge: LEGACY_BADGE_TITAN1,
		});
		const chat = await loadChatAuthors([veteran.steamId]);
		expect(chat.get(veteran.steamId)?.flair).toEqual(want);
		const social = await loadSocialAuthors(ids);
		expect(social.get(veteranId)?.flair).toEqual(want);
		const [row] = await profilesByUserIds([veteranId]);
		expect(row ? playerRef(row).flair : undefined).toEqual(want);
	});
});

describe("no query per row", () => {
	afterEach(() => {
		mongoose.set("debug", false);
	});

	test("cards of medal wearers cost the same queries as plain ones", async () => {
		const wearers: string[] = [];
		for (let i = 0; i < 8; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential seed
			const p = await player(new Date(Date.UTC(2018 + i, 6, 1)));
			await equipFlair(p.steamId, "badge", LEGACY_BADGE_TITAN2);
			wearers.push(String(p.userId));
		}
		const plain = await player();
		const queries: string[] = [];
		mongoose.set("debug", (collection: string, method: string) => {
			queries.push(`${collection}.${method}`);
		});
		const cards = await loadUserCards(wearers);
		const many = queries.splice(0).length;
		await loadUserCards([String(plain.userId)]);
		const one = queries.splice(0).length;
		expect(many).toBe(one);
		expect(wearers.map((id) => cards.get(id)?.flair?.badgeYear)).toEqual([
			2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
		]);
	});
});
