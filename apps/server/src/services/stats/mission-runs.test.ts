// The finished MvM runs and one of them (#1893), from rows as the recorder
// saves them.
//   cd apps/server && bun test src/services/stats/mission-runs.test.ts
import { describe, expect, test } from "bun:test";
import { NovusMissionCompletionModel, ProfileModel } from "@hype/db";

import { clearCache } from "./cache";
import { missionRecords } from "./mission-records";
import type { RunsWanted } from "./mission-runs";
import {
	ADA,
	BOB,
	CAT,
	detail,
	idsOf,
	list,
	MINUTE,
	saveRun,
	saveTry,
	server,
	WON_AT,
} from "./mission-runs.fixtures";
import {
	ago,
	makeProfile,
	ObjectId,
	setupStatsDatabase,
} from "./stats.fixtures";

setupStatsDatabase();

describe("the finished runs", () => {
	test("newest first, the unranked and the older ones too", async () => {
		const older = await saveRun({
			completedAt: ago(3 * MINUTE),
			time: -1,
			unranked: undefined,
		});
		await NovusMissionCompletionModel.collection.updateMany(
			{ sessionId: older },
			{ $unset: { unranked: 1 } }
		);
		const late = await saveRun({
			completedAt: ago(2 * MINUTE),
			unranked: "late",
		});
		const ranked = await saveRun({}, [{ steamId: ADA }, { steamId: BOB }]);
		const { items, pages, total } = await list();
		expect(items.map((run) => [run.id, run.status, run.seconds])).toEqual([
			[String(ranked), "ranked", 300],
			[String(late), "unranked", 300],
			[String(older), "older", null],
		]);
		expect(items[1]?.unranked).toBe("late");
		expect(items[0]?.players.map((p) => p.steamId)).toEqual([ADA, BOB]);
		expect([pages, total]).toEqual([1, 3]);
	});

	test("one that does not count is there only when asked for", async () => {
		const id = await saveRun({
			invalid: "cheats",
			invalidWave: 1,
			stars: 3,
			unranked: "cheats",
		});
		expect(await idsOf()).toEqual([]);
		const { items } = await list({ invalid: true });
		expect(items[0]).toMatchObject({
			id: String(id),
			invalid: { reason: "cheats", wave: 1 },
			status: "invalid",
		});
		expect(items[0]).not.toHaveProperty("stars");
	});

	test("the choices find a run by map, mode, class and player", async () => {
		await makeProfile({ name: "Ada", steamId: ADA });
		const medic = await saveRun({}, [
			{ classes: [7], steamId: ADA },
			{ classes: [1, 3], steamId: BOB },
		]);
		const x1000 = await saveRun(
			{ completedAt: ago(2 * MINUTE), map: "mvm_decoy", x1000: true },
			[{ classes: [1], steamId: ADA }]
		);
		expect(await idsOf({ map: "mvm_decoy" })).toEqual([String(x1000)]);
		expect(await idsOf({ mode: "x1000" })).toEqual([String(x1000)]);
		expect(await idsOf({ mode: "normal" })).toEqual([String(medic)]);
		expect(await idsOf({ mode: "extended" })).toEqual([]);
		expect(await idsOf({ class: "pyro" })).toEqual([String(medic)]);
		expect(await idsOf({ class: "scout", q: "ada" })).toEqual([String(x1000)]);
		expect(await idsOf({ q: BOB })).toEqual([String(medic)]);
		expect(await idsOf({ q: "crash cou" })).toEqual([String(medic)]);
		expect(await idsOf({ q: "nobody" })).toEqual([]);
		expect((await list()).maps).toEqual(["mvm_coaltown", "mvm_decoy"]);
	});

	test("a link with the old name of a mission finds its runs", async () => {
		const run = await saveRun({
			map: "mvm_overflow_b6",
			popfile: "mvm_overflow_b6_adv_advanced",
		});
		await saveRun({ completedAt: ago(2 * MINUTE) });
		const { items, missions } = await list({
			mission: "mvm_overflow_b6_advanced",
		});
		expect(items.map(({ id }) => id)).toEqual([String(run)]);
		expect(missions.map(({ id }) => id)).toEqual([
			"mvm_overflow_b6_adv_advanced",
		]);
	});

	test("a mission played on two maps: each run has its own", async () => {
		const popfile = "666_nightmare";
		const king = await saveRun({ map: "koth_king", popfile });
		const keep = await saveRun({
			completedAt: ago(2 * MINUTE),
			map: "cp_degrootkeep",
			popfile,
		});
		const { items, maps } = await list();
		expect(items.map((run) => [run.id, run.mission.map])).toEqual([
			[String(king), "koth_king"],
			[String(keep), "cp_degrootkeep"],
		]);
		expect(new Set(items.map((run) => run.mission.id))).toEqual(
			new Set([popfile])
		);
		expect(maps).toEqual(["cp_degrootkeep", "koth_king"]);
		expect(await idsOf({ map: "koth_king" })).toEqual([String(king)]);
		expect(await idsOf({ q: "degroot" })).toEqual([String(keep)]);
		expect((await detail(keep)).mission.map).toBe("cp_degrootkeep");
		expect((await list({ player: ADA })).maps).toEqual(maps);
	});

	test("the mission itself has the map with the most runs", async () => {
		const popfile = "666_nightmare";
		await saveRun({ map: "cp_degrootkeep", popfile });
		await saveRun({ map: "koth_king", popfile });
		const mapOf = async () => {
			clearCache("mission-times:");
			return (await missionRecords()).get(popfile)?.map;
		};
		// As many runs on both: by name, never the one that was read first.
		expect(await mapOf()).toBe("cp_degrootkeep");
		await saveRun({ map: "koth_king", popfile });
		expect(await mapOf()).toBe("koth_king");
	});

	test("the difficulty is the one the pages write", async () => {
		const popfile = "mvm_coaltown_adv_unlisted";
		const id = await saveRun({ popfile });
		const { items } = await list({ tier: "advanced" });
		expect(items.map((run) => run.id)).toEqual([String(id)]);
		expect(items[0]?.mission).toMatchObject({ id: popfile, tier: "other" });
		expect(await idsOf({ tier: "intermediate" })).toEqual([]);
		expect(await idsOf({ tier: "other" })).toEqual([]);
	});

	test("a search finds the names as the pages write them", async () => {
		const id = await saveRun({ popfile: "mvm_coaltown_adv_mann-euvers" });
		await saveRun({ map: "mvm_decoy", popfile: "mvm_decoy_adv_drill" });
		const searches = [
			"coal town",
			"coaltown",
			"mvm_coaltown",
			"Mann-euvers",
			"manneuvers",
			"manneuvers coal",
		];
		const found = await Promise.all(searches.map((q) => idsOf({ q })));
		expect(found).toEqual(searches.map(() => [String(id)]));
		// Every word has to be there, and a mark alone is no word.
		expect(await idsOf({ q: "coal drill" })).toEqual([]);
		expect(await idsOf({ q: "-" })).toEqual([]);
	});

	test("a name many players share finds the ones with runs", async () => {
		await makeProfile({ name: "Alexandra", score: 1, steamId: ADA });
		await ProfileModel.insertMany(
			Array.from({ length: 201 }, (_, n) => ({
				name: `Alex ${n}`,
				score: 1000 + n,
				steamId: String(76_561_198_800_000_000n + BigInt(n)),
				userId: new ObjectId(),
			}))
		);
		const id = await saveRun();
		expect(await idsOf({ q: "alex" })).toEqual([String(id)]);
		expect(await idsOf({ q: "alex 7" })).toEqual([]);
	});

	test("a name with colour codes is found as the pages write it", async () => {
		await makeProfile({ name: "<#ef8141>Adabella", steamId: ADA });
		const id = await saveRun();
		expect(await idsOf({ q: "adabella" })).toEqual([String(id)]);
		expect(await idsOf({ q: "ef8141" })).toEqual([]);
	});

	test("a name is found from two letters, in any case, without its accents", async () => {
		await Promise.all([
			makeProfile({ name: "Mr. Élan", steamId: ADA }),
			makeProfile({ name: "Emr", steamId: BOB }),
			makeProfile({ name: "MR hidden", steamId: CAT }),
		]);
		await ProfileModel.updateOne(
			{ steamId: CAT },
			{ $set: { "settings.privateProfile": true } }
		);
		const id = await saveRun();
		await saveRun({}, [{ steamId: BOB }]);
		await saveRun({}, [{ steamId: CAT }]);
		const searches = ["mr", "MR", "mr.", "mr. elan", "Mr. Élan"];
		const found = await Promise.all(searches.map((q) => idsOf({ q })));
		expect(found).toEqual(searches.map(() => [String(id)]));
		expect(await idsOf({ q: "mr. elana" })).toEqual([]);
	});

	test("maps and servers with only invalid runs wait for those", async () => {
		const [fair, cheated] = await Promise.all([
			server({ address: "127.0.0.1:27015", alias: "Fair" }),
			server({ address: "127.0.0.1:27016", alias: "Cheated" }),
		]);
		await saveRun({ serverId: fair._id });
		await saveRun({
			invalid: "cheats",
			map: "mvm_decoy",
			serverId: cheated._id,
			unranked: "cheats",
		});
		const choices = async (wanted: RunsWanted) => {
			const { maps, servers } = await list(wanted);
			return { maps, servers: servers.map((choice) => choice.name) };
		};
		expect(await choices({})).toEqual({
			maps: ["mvm_coaltown"],
			servers: ["[HK] Fair"],
		});
		expect(await choices({ invalid: true })).toEqual({
			maps: ["mvm_coaltown", "mvm_decoy"],
			servers: ["[HK] Cheated", "[HK] Fair"],
		});
	});

	test("a server by its name, a number on the second of one name", async () => {
		const first = await server({ address: "127.0.0.1:27015" });
		const second = await server({ address: "127.0.0.1:27016" });
		const one = await saveRun({ serverId: first._id });
		await saveRun({ completedAt: ago(2 * MINUTE), serverId: second._id });
		await saveRun({ completedAt: ago(3 * MINUTE) });
		const { items, servers } = await list();
		expect(items.map((run) => run.server?.name)).toEqual([
			"[HK] MvM",
			"[HK] MvM 2",
			undefined,
		]);
		expect(servers.map((choice) => choice.name)).toEqual([
			"[HK] MvM",
			"[HK] MvM 2",
		]);
		expect(await idsOf({ server: String(first._id) })).toEqual([String(one)]);
	});
});

describe("the runs of one player", () => {
	test("are only theirs, whatever a mission is called", async () => {
		const own = await saveRun({}, [{ steamId: ADA }, { steamId: BOB }]);
		const named = await saveRun(
			{ completedAt: ago(2 * MINUTE), popfile: `mvm_coaltown_${ADA}` },
			[{ steamId: BOB }]
		);
		expect(await idsOf({ q: ADA })).toEqual([String(own), String(named)]);
		expect(await idsOf({ player: ADA })).toEqual([String(own)]);
		expect(await idsOf({ player: CAT })).toEqual([]);
	});

	test("the class is the player's own", async () => {
		const id = await saveRun({}, [
			{ classes: [7], steamId: ADA },
			{ classes: [1], steamId: BOB },
		]);
		expect(await idsOf({ class: "medic", player: ADA })).toEqual([String(id)]);
		expect(await idsOf({ class: "scout", player: ADA })).toEqual([]);
	});

	test("have their place on the board and the player's own best", async () => {
		const at = (minutes: number) => ({ completedAt: ago(minutes * MINUTE) });
		const slow = await saveRun({ ...at(4), time: 400 });
		const best = await saveRun({ ...at(3), time: 300 });
		const rival = await saveRun({ ...at(5), time: 200 }, [{ steamId: BOB }]);
		const late = await saveRun({ ...at(2), time: 100, unranked: "late" });
		const x1000 = await saveRun({ ...at(1), time: 900, x1000: true }, [
			{ steamId: ADA },
			{ steamId: BOB },
		]);
		const marks = async (wanted: RunsWanted) =>
			(await list(wanted)).items.map(({ id, personalBest, rank }) => [
				id,
				rank,
				personalBest,
			]);
		expect(await marks({ player: ADA })).toEqual([
			[String(x1000), 1, true],
			[String(late), undefined, undefined],
			[String(best), 2, true],
			[String(slow), undefined, undefined],
		]);
		expect(await marks({ mode: "normal" })).toEqual([
			[String(late), undefined, undefined],
			[String(best), 2, undefined],
			[String(slow), undefined, undefined],
			[String(rival), 1, undefined],
		]);
		expect(await idsOf({ best: true, player: ADA })).toEqual([
			String(x1000),
			String(best),
		]);
		expect(await idsOf({ best: true, mode: "normal", player: ADA })).toEqual([
			String(best),
		]);
	});

	test("give only the maps they were played on", async () => {
		await saveRun();
		await saveRun({ invalid: "cheats", map: "mvm_decoy", unranked: "cheats" });
		await saveRun({ map: "mvm_mannworks" }, [{ steamId: BOB }]);
		expect((await list({ player: ADA })).maps).toEqual(["mvm_coaltown"]);
		expect((await list({ invalid: true, player: ADA })).maps).toEqual([
			"mvm_coaltown",
			"mvm_decoy",
		]);
	});
});

describe("one run", () => {
	test("every try, every player and only the numbers that were saved", async () => {
		const id = await saveRun({}, [{ steamId: ADA }, { steamId: BOB }]);
		await Promise.all([
			saveTry(id, ADA, { classes: [1, 7], damage: 100, success: false }),
			saveTry(id, CAT, { class: 3, damage: 500, success: false }),
			saveTry(id, ADA, { class: 7, damage: 50, healing: 0, playedAt: WON_AT }),
			saveTry(id, BOB, { damage: 900, kills: 4, playedAt: WON_AT }),
		]);
		const run = await detail(id);
		expect(run.stats).toEqual(["damage", "kills", "healing"]);
		expect(run.lostTries).toBe(1);
		expect(
			run.players.map((p) => [p.steamId, p.finished, p.classes, p.wavesPlayed])
		).toEqual([
			[BOB, true, undefined, 1],
			[ADA, true, ["scout", "medic"], 1],
			[CAT, false, ["pyro"], 0],
		]);
		expect(run.players.map((p) => p.stats)).toEqual([
			{ damage: 900, kills: 4 },
			{ damage: 150, healing: 0, kills: 0 },
			{ damage: 500, kills: 0 },
		]);
		expect(run.tries.map((one) => [one.wave, one.won])).toEqual([
			[1, false],
			[1, true],
		]);
		expect(run.tries[0]?.players.map((p) => p.steamId)).toEqual([CAT, ADA]);
	});

	test("the server of its waves when the run has none", async () => {
		const { _id } = await server({ address: "127.0.0.1:27015" });
		const id = await saveRun();
		await saveTry(id, ADA, { serverId: _id });
		expect((await detail(id)).server).toEqual({
			id: String(_id),
			name: "[HK] MvM",
		});
	});

	test("without waves it says who finished, and no numbers", async () => {
		const run = await detail(await saveRun());
		expect(run).toMatchObject({ lostTries: 0, stats: [], tries: [] });
		expect(run.players).toMatchObject([
			{ finished: true, stats: {}, steamId: ADA },
		]);
		expect(run).not.toHaveProperty("server");
	});

	test("it says what a player got for it, unless the run does not count", async () => {
		const rewards = [
			{ kind: "pr", seconds: 12.4, xp: 500 },
			{ kind: "passed", passed: 3, place: 5, xp: 300 },
		];
		const ranked = await detail(await saveRun({ rewards }));
		const lines = [
			"New PR, 12.4 s faster: +500 XP",
			"Passed 3 players, now 5th: +300 XP",
		];
		expect(ranked.players[0]?.rewards).toEqual(lines);
		// In a list only of the player it is about.
		const [own] = (await list({ player: ADA })).items;
		expect(own?.rewards).toEqual(lines);
		const [anyone] = (await list()).items;
		expect(anyone).not.toHaveProperty("rewards");
		const invalid = await detail(
			await saveRun({ invalid: "staff", rewards, unranked: "admin" })
		);
		expect(invalid.players[0]).not.toHaveProperty("rewards");
	});

	test("one nobody finished is not found", async () => {
		await expect(detail(new ObjectId())).rejects.toMatchObject({ status: 404 });
	});
});
