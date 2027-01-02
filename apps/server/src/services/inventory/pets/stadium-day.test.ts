// The stadium of the day (#6993): one map for each region and UTC day, which
// stays, and whose pets earn double.
//
// Run: bun test src/services/inventory/pets/stadium-day.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { STADIUM } from "@hype/contracts/pets/stadiums";
import { MapDayModel, PetStadiumDayModel, PetStadiumPickModel } from "@hype/db";

import {
	makePlayer,
	type Player,
	setupHistoryDb,
} from "../history-test-helpers";
import {
	isStadiumOfDay,
	pickStadiumsOfDay,
	stadiumOfDay,
	stadiumsOfDay,
} from "./stadium-day";
import { openServer, playOn } from "./stadium-testing";
import { settleDueStadiums } from "./stadium-upkeep";
import { listStadiums, stadiumDetail } from "./stadium-views";
import { placePet } from "./stadiums";
import { givePet } from "./testing";

setupHistoryDb();

const MAP = "pl_upward";
const DAY = "2026-12-28";
const NOW = new Date(`${DAY}T06:00:00Z`);
const HOUR_MS = 3_600_000;
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS);
const live = new AbortController().signal;

describe("the pick", () => {
	test("is one map of the region, and stays when the rotation changes", async () => {
		await openServer([MAP], { region: "SEA" });
		await openServer(["cp_dustbowl"], { region: "EU" });
		expect(await stadiumOfDay("SEA", NOW)).toBe(MAP);
		expect(await stadiumOfDay("EU", NOW)).toBe("cp_dustbowl");
		expect(await stadiumOfDay("US", NOW)).toBeNull();
		await PetStadiumPickModel.updateOne(
			{ day: DAY, region: "SEA" },
			{ map: "pl_gone" }
		);
		expect(await stadiumOfDay("SEA", later(3))).toBe("pl_gone");
		expect(await isStadiumOfDay("pl_gone", NOW)).toBe(true);
		expect(await isStadiumOfDay("pl_gone", NOW, "SEA")).toBe(true);
		expect(await isStadiumOfDay("pl_gone", NOW, "EU")).toBe(false);
		expect(await isStadiumOfDay(MAP, NOW)).toBe(false);
	});

	test("is the same for everybody who asks at once", async () => {
		await openServer([MAP, "pl_badwater", "cp_dustbowl", "ctf_2fort"]);
		const picks = await Promise.all(
			Array.from({ length: 6 }, () => stadiumOfDay("SEA", NOW))
		);
		expect(new Set(picks).size).toBe(1);
		expect(await PetStadiumPickModel.countDocuments({})).toBe(1);
	});

	test("is another map on the next days", async () => {
		await openServer([MAP, "pl_badwater", "cp_dustbowl"]);
		const picks = [
			await stadiumOfDay("SEA", NOW),
			await stadiumOfDay("SEA", later(24)),
			await stadiumOfDay("SEA", later(48)),
		];
		expect(new Set(picks).size).toBe(3);
	});

	test("leaves out servers where play pays nothing, and missions", async () => {
		await openServer(["pl_idle"], { tags: ["idle"] });
		await openServer(["mvm_decoy", "mvm_mannworks", MAP]);
		expect(await stadiumOfDay("SEA", NOW)).toBe(MAP);
	});

	test("is one of the maps that were played most", async () => {
		const maps = Array.from({ length: 30 }, (_, i) => `koth_map${i}x`);
		await openServer(maps);
		const played = maps.slice(10);
		await MapDayModel.create(
			played.map((mapName) => ({
				day: "2026-12-27",
				mapName,
				sampleSeconds: 600,
			}))
		);
		const picks = await Promise.all(
			[0, 24, 48, 72].map((hours) => stadiumOfDay("SEA", later(hours)))
		);
		for (const pick of picks) {
			expect(played).toContain(pick ?? "");
		}
	});

	test("is made by the job, for the next day an hour before it starts", async () => {
		await openServer([MAP, "pl_badwater"]);
		const days = async () =>
			(await PetStadiumPickModel.find({}).sort({ day: 1 }).lean()).map(
				({ day }) => day
			);
		await pickStadiumsOfDay(NOW);
		expect(await days()).toEqual([DAY]);
		await pickStadiumsOfDay(new Date(`${DAY}T23:30:00Z`));
		expect(await days()).toEqual([DAY, "2026-12-29"]);
		expect((await stadiumsOfDay(NOW)).size).toBe(1);
	});
});

describe("its pets", () => {
	let holder: Player;
	let server: Awaited<ReturnType<typeof openServer>>;

	beforeEach(async () => {
		holder = await makePlayer("holder");
		server = await openServer([MAP, "ctf_2fort", "koth_harvest_final"]);
	});

	const enter = async (now: Date) => {
		await playOn(server, MAP, [holder], now);
		await placePet(holder, MAP, (await givePet(holder)).id, now);
	};
	const pick = (map: string, day = DAY) =>
		PetStadiumPickModel.create({ day, map, region: "SEA" });
	const earned = async () =>
		(
			await PetStadiumDayModel.find({ userId: holder.userId })
				.sort({ day: 1 })
				.lean()
		).map(({ cents, day }) => [day, cents]);

	test("earn double, and those on another map do not", async () => {
		await pick(MAP);
		await enter(NOW);
		await settleDueStadiums(live, later(3));
		expect(await earned()).toEqual([[DAY, 2 * (10 + 12 + 14)]]);
		await PetStadiumPickModel.updateOne({}, { map: "ctf_2fort" });
		await settleDueStadiums(live, later(4));
		expect(await earned()).toEqual([[DAY, 2 * (10 + 12 + 14) + 16]]);
	});

	test("earn double only for the hours that end that day", async () => {
		await pick(MAP);
		await enter(new Date(`${DAY}T20:57:00Z`));
		await settleDueStadiums(live, new Date("2026-12-29T02:00:00Z"));
		expect(await earned()).toEqual([
			[DAY, 2 * (10 + 12 + 14)],
			["2026-12-29", 16 + 18],
		]);
	});

	test("earn no more than the most of a day", async () => {
		await pick(MAP);
		await enter(NOW);
		await PetStadiumDayModel.create({
			cents: STADIUM.dayCents - 15,
			day: DAY,
			userId: holder.userId,
		});
		await settleDueStadiums(live, later(1));
		expect(await earned()).toEqual([[DAY, STADIUM.dayCents]]);
	});

	test("have it marked and first in the list", async () => {
		await pick("koth_harvest");
		await enter(NOW);
		const { rows } = await listStadiums(null, { page: 1, q: "" }, NOW);
		expect(rows.map(({ map, today }) => [map, today])).toEqual([
			["koth_harvest", true],
			[MAP, false],
			["ctf_2fort", false],
		]);
		expect((await stadiumDetail(null, "koth_harvest", NOW)).today).toBe(true);
	});
});
