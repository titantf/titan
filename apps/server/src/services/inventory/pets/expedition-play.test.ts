// Play shortens a pet expedition (#6995): a minute counts once however often it
// is reported, never more than half of the trip, and never for a trip that is
// back or collected. What the trip pays stays the same.
//
// Run: bun test src/services/inventory/pets/expedition-play.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { PET_EGG_KEYS } from "@hype/contracts/pets/eggs";
import {
	dailyPlaces,
	type ExpeditionHours,
	expeditionPlayMax,
	placeMap,
} from "@hype/contracts/pets/expeditions";
import { PetExpeditionModel, ProfileModel } from "@hype/db";

import {
	makePlayer,
	type Player,
	setupHistoryDb,
} from "../history-test-helpers";
import { sendAgain } from "./expedition-again";
import { countPlay, playersOnMaps } from "./expedition-play";
import { myExpeditions } from "./expedition-views";
import { callBackTrip, collectTrip, sendPets } from "./expeditions";
import { openServer, playOn } from "./stadium-testing";
import { givePet } from "./testing";

setupHistoryDb();

const MAP = "ctf_2fort";
const NOW = new Date("2026-12-28T12:00:00Z");
const MINUTE_MS = 60_000;
const minutes = (count: number) => new Date(NOW.getTime() + count * MINUTE_MS);

let player: Player;
let petId: string;

beforeEach(async () => {
	player = await makePlayer("sender");
	petId = (await givePet(player)).id;
});

const send = (hours: ExpeditionHours = 1) =>
	sendPets(player, { hours, petIds: [petId], place: MAP }, NOW);

const onMap = (map = MAP) => new Map([[map, [player.steamId]]]);

const kept = (id: string) => PetExpeditionModel.findById(id).lean();

const refused = (trip: Promise<unknown>, code: string) =>
	expect(trip).rejects.toMatchObject({ code });

/** Play from minute `from`, one report a minute. */
async function play(count: number, from = 1) {
	for (let at = 0; at < count; at += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one minute after the other
		await countPlay(onMap(), minutes(from + at));
	}
}

describe("a minute of play", () => {
	test("takes a minute off the trip, and the pay stays", async () => {
		const { trip } = await send();
		const before = await kept(trip.id);
		await play(10);
		const after = await kept(trip.id);
		expect(after?.playedMinutes).toBe(10);
		expect(after?.returnsAt).toEqual(minutes(50));
		expect(after?.dueAt).toEqual(minutes(60));
		expect(after?.rewards).toEqual(before?.rewards);
		expect(after?.log).toEqual(before?.log);

		await refused(
			collectTrip(player, trip.id, minutes(49)),
			"EXPEDITION_NOT_BACK"
		);
		await collectTrip(player, trip.id, minutes(50));
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		expect(profile?.credits).toBe(before?.rewards.credits ?? -1);
	});

	test("counts once when it is reported twice at once", async () => {
		const { trip } = await send();
		const answers = await Promise.all(
			Array.from({ length: 4 }, () => countPlay(onMap(), minutes(1)))
		);
		expect(answers.reduce((sum, count) => sum + count, 0)).toBe(1);
		expect(
			await countPlay(onMap(), new Date(minutes(1).getTime() + 30_000))
		).toBe(0);
		expect((await kept(trip.id))?.playedMinutes).toBe(1);
	});

	test("stops at half of the trip", async () => {
		const { trip } = await send();
		await PetExpeditionModel.updateOne(
			{ _id: trip.id },
			{ $set: { playedMinutes: 28, returnsAt: minutes(32) } }
		);
		await play(4);
		const row = await kept(trip.id);
		expect(row?.playedMinutes).toBe(expeditionPlayMax(1));
		expect(row?.returnsAt).toEqual(minutes(30));
	});

	test("changes nothing on a trip that is back, collected or called back", async () => {
		const first = await send();
		expect(await countPlay(onMap(), minutes(60))).toBe(0);
		await collectTrip(player, first.trip.id, minutes(60));
		const collected = await kept(first.trip.id);
		expect(await countPlay(onMap(), minutes(5))).toBe(0);
		expect(await kept(first.trip.id)).toEqual(collected);

		const second = await sendAgain(player, first.trip.id, NOW);
		await callBackTrip(player, second.trip.id, minutes(2));
		expect(await countPlay(onMap(), minutes(3))).toBe(0);
	});

	test("counts on a trip from before the change", async () => {
		const { trip } = await send();
		await PetExpeditionModel.collection.updateOne(
			{ state: "away" },
			{ $unset: { dueAt: "", playedAt: "", playedMinutes: "" } }
		);
		await play(2);
		const row = await kept(trip.id);
		expect(row?.dueAt).toEqual(minutes(60));
		expect(row?.returnsAt).toEqual(minutes(58));
	});

	test("does not open a second egg on the day the trip was planned for", async () => {
		const late = new Date("2026-12-28T23:30:00Z");
		const { trip } = await sendPets(
			player,
			{ hours: 1, petIds: [petId], place: MAP },
			late
		);
		await PetExpeditionModel.updateOne(
			{ _id: trip.id },
			{ $set: { "rewards.egg": PET_EGG_KEYS[0] } }
		);
		for (let at = 1; at <= 30; at += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one minute after the other
			await countPlay(onMap(), new Date(late.getTime() + at * MINUTE_MS));
		}
		const mine = await myExpeditions(
			player.userId,
			new Date("2026-12-29T00:00:00Z")
		);
		expect(mine.trips[0]?.returnsAt).toBe("2026-12-29T00:00:00.000Z");
		const back = await myExpeditions(
			player.userId,
			new Date("2026-12-29T00:01:00Z")
		);
		expect(back.eggFoundAt).toBe("2026-12-29T00:30:00.000Z");
	});
});

describe("who plays on the map", () => {
	test("is read from our own servers, whatever the version of the map", async () => {
		const other = await makePlayer("other");
		const server = await openServer(["koth_harvest_final"]);
		await playOn(server, "koth_harvest_final", [player], NOW);
		const idle = await openServer([MAP], { tags: ["idle"] });
		await playOn(idle, MAP, [other], NOW);
		const players = await playersOnMaps(NOW);
		expect([...players.values()].flat()).toEqual([player.steamId]);

		const { trip } = await sendPets(
			player,
			{ hours: 1, petIds: [petId], place: "koth_harvest_final" },
			NOW
		);
		expect(await countPlay(players, minutes(1))).toBe(1);
		expect((await kept(trip.id))?.playedMinutes).toBe(1);
	});

	test("another map brings nobody home sooner", async () => {
		await send();
		expect(await countPlay(onMap("pl_upward"), minutes(1))).toBe(0);
	});
});

describe("what happened so far", () => {
	test("shows with the time, and the end only once they are back", async () => {
		const { trip } = await send(8);
		const log = (await kept(trip.id))?.log ?? [];
		expect(trip.events.map(({ text }) => text)).toEqual(log.slice(0, 1));
		const nearly = await myExpeditions(player.userId, minutes(8 * 60 - 1));
		expect(nearly.trips[0]?.events.map(({ text }) => text)).toEqual(
			log.slice(0, -1)
		);
		const back = await myExpeditions(player.userId, minutes(8 * 60));
		expect(back.trips[0]).toMatchObject({ events: [], result: { log } });
	});
});

describe("the same team again", () => {
	test("goes to the same map for as long, once the trip is collected", async () => {
		const { trip } = await send();
		await refused(
			sendAgain(player, trip.id, minutes(60)),
			"EXPEDITION_NOT_COLLECTED"
		);
		await collectTrip(player, trip.id, minutes(60));
		const again = await sendAgain(player, trip.id, minutes(61));
		expect(again.trip).toMatchObject({ hours: 1, place: MAP });
		expect(again.trip.pets.map(({ serial }) => serial)).toEqual(
			trip.pets.map(({ serial }) => serial)
		);
		await refused(sendAgain(player, trip.id, minutes(62)), "TEAM_CHANGED");
		const other = await makePlayer("other");
		await refused(sendAgain(other, trip.id, minutes(62)), "ITEM_NOT_FOUND");
	});

	test("a map of the day is open on its day only", async () => {
		const [place] = dailyPlaces(NOW);
		if (!place) {
			throw new Error("the day has no map");
		}
		expect(placeMap(place)).toContain(place.key);
		const { trip } = await sendPets(
			player,
			{ hours: 1, petIds: [petId], place: place.key },
			NOW
		);
		await collectTrip(player, trip.id, minutes(60));
		await refused(
			sendAgain(player, trip.id, minutes(24 * 60)),
			"EXPEDITION_CLOSED"
		);
	});
});
