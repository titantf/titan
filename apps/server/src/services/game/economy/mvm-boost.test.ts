// MvM XP boost (#140): 2x on MvM, 4x while every defender slot holds a human.
// Pure curve first, then who counts as a defender (real players on RED only).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { GamePresenceModel, mongoose } from "@hype/db";

import { clearGameDb, setupGameTests } from "../testing/setup";
import { mvmBoostPct, type ServerBoostState, xpBonusPct } from "./boosts";
import type { LocalTime } from "./clock";
import {
	loadMvmFill,
	MVM_XP_BOOST,
	mvmFillPct,
	mvmFull,
	mvmSlots,
} from "./mvm-boost";

const state = (over: Partial<ServerBoostState> = {}): ServerBoostState => ({
	at: 0,
	gemsEvent: "",
	humans: 10,
	isMvM: true,
	partyPack: null,
	raid: { active: false, gamemode: "" },
	sponsor: null,
	xpEvent: "",
	...over,
});

const tuesday: LocalTime = {
	hour: 14,
	month: 3,
	timeZone: "UTC",
	weekday: "Tuesday",
};

describe("MvM boost curve (pure)", () => {
	test("2x up to half the slots, 4x only when every slot is taken", () => {
		const pct = (defenders: number) => mvmFillPct({ defenders, slots: 10 });
		const filled = [0, 1, 5, 6, 7, 8, 9, 10, 11].map(pct);
		expect(filled).toEqual([100, 100, 100, 140, 180, 220, 260, 300, 300]);
		expect(MVM_XP_BOOST.basePct).toBe(100);
		expect(MVM_XP_BOOST.fullPct).toBe(300);
	});

	test("slots are clamped to TF2's MvM limits; unknown slots need 10", () => {
		expect(mvmSlots(0)).toBe(10);
		expect(mvmSlots(1)).toBe(6);
		expect(mvmSlots(6)).toBe(6);
		expect(mvmSlots(32)).toBe(10);
		// A server reporting 1 slot is not "full" with one player.
		expect(mvmFull({ defenders: 1, slots: 1 })).toBe(false);
		expect(mvmFull({ defenders: 6, slots: 1 })).toBe(true);
		expect(mvmFull({ defenders: 9, slots: 0 })).toBe(false);
		expect(mvmFillPct({ defenders: 5, slots: 6 })).toBe(230);
	});

	test("only on MvM, and it stacks with the other boosts", () => {
		const bonus = (defenders: number) =>
			xpBonusPct({
				local: tuesday,
				name: "",
				sessionSeconds: 0,
				state: state({ mvm: { defenders, slots: 10 } }),
				userId: "u",
			});
		expect(mvmBoostPct(state({ isMvM: false }))).toBe(0);
		expect(bonus(10)).toBe(300);
		expect(bonus(4)).toBe(100);
		// No fill read yet: the open sessions count.
		expect(mvmBoostPct(state({ humans: 10 }))).toBe(300);
	});
});

describe("MvM defenders (who fills the server)", () => {
	const serverId = new mongoose.Types.ObjectId();
	let seq = 0;

	beforeAll(async () => {
		await setupGameTests(["GamePresence"]);
	}, 120_000);

	beforeEach(async () => {
		await clearGameDb();
	});

	async function session(steamId: string, ended = false) {
		seq += 1;
		const at = new Date();
		await GamePresenceModel.create({
			endedAt: ended ? at : null,
			installId: "mvm-install",
			lastSeenAt: at,
			serverId,
			sessionId: `mvm-install:${seq}`,
			startedAt: at,
			steamId,
		});
	}

	test("only humans on RED with an open session count", async () => {
		await session("76561198000000001");
		await session("76561198000000001"); // reconnect: still one player
		await session("76561198000000002");
		await session("76561198000000003"); // spectating
		await session("76561198000000004", true); // left
		const fill = await loadMvmFill(serverId, {
			playerList: [
				{ steamId: "76561198000000001", team: 2 },
				{ steamId: "76561198000000002", team: 2 },
				{ steamId: "76561198000000003", team: 1 },
				{ steamId: "76561198000000004", team: 2 },
				{ steamId: "", team: 3 }, // a robot
			],
			slots: 10,
		});
		expect(fill).toEqual({ defenders: 2, slots: 10 });
	});

	test("on a normal map (Attack on Teufort) the players' side can be BLU", async () => {
		await session("76561198000000001");
		await session("76561198000000002");
		await session("76561198000000003"); // spectating
		const playerList = [
			{ steamId: "76561198000000001", team: 3 },
			{ steamId: "76561198000000002", team: 3 },
			{ steamId: "76561198000000003", team: 1 },
			{ steamId: "", team: 2 }, // a robot
		];
		const on = async (map: string) =>
			(await loadMvmFill(serverId, { map, playerList, slots: 10 })).defenders;
		expect(await on("pl_upward")).toBe(2);
		// On an mvm_ map the defenders are RED: a human on BLU fills no slot.
		expect(await on("mvm_decoy")).toBe(0);
	});

	test("without plugin rows the open sessions count", async () => {
		await session("76561198000000001");
		await session("76561198000000002");
		const robotsOnly = { playerList: [{ steamId: "" }], slots: 0 };
		expect(await loadMvmFill(serverId, robotsOnly)).toEqual({
			defenders: 2,
			slots: 0,
		});
		expect(await loadMvmFill(serverId, null)).toEqual({
			defenders: 2,
			slots: 0,
		});
	});
});
