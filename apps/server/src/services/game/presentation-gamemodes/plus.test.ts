// Titan+ in game: every perk a player sets with a command (`plus.set`), copying
// another player's lost trails, and the `plus` section the plugins read.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { ProfileModel, UserModel } from "@hype/db";
import {
	LOST_TRAIL_PARTICLES,
	LOST_TRAIL_SPECIAL,
	LOST_TRAIL_TAUNT_FROM,
	PlusSectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	C,
	givePlus,
	join,
	ok,
	rejected,
	run,
	section,
} from "./presentation-gamemodes.fixtures";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(clearGameDb);

const effect = (index: number) => LOST_TRAIL_PARTICLES[index] ?? "missing";
const HAT = effect(0);
const HAT_LAST = effect(LOST_TRAIL_TAUNT_FROM - 1);
const TAUNT = effect(LOST_TRAIL_TAUNT_FROM);

/** `plus.set` of one lost trail. */
const trail = (point: string, value: string | undefined) => ({
	field: "lostTrail",
	point,
	value,
});

describe("plus.set and plus.lostTrails.copy", () => {
	test("every field but the lost trails needs Titan+", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		rejected(
			await run(sim, "plus.set", A, { field: "tag", value: "Boss" }),
			"PLUS_REQUIRED"
		);
	});

	test("tag, colours, trail and target HUD colour land in the plus section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		ok(
			await run(sim, "plus.set", A, {
				field: "tag",
				value: "  The\u0007 Boss  ",
			})
		);
		ok(await run(sim, "plus.set", A, { field: "tagColor", value: "#ff8800" }));
		ok(
			await run(sim, "plus.set", A, { field: "prefixColor", value: "8cc152" })
		);
		ok(await run(sim, "plus.set", A, { field: "trailType", value: 2 }));
		ok(await run(sim, "plus.set", A, { field: "trailColor", value: "00ff00" }));
		const hud = ok<{ applied: string[] }>(
			await run(sim, "plus.set", A, { field: "hudColor", value: "abcdef80" })
		);
		expect(hud.applied).toEqual(["targetHudColor"]);
		rejected(
			await run(sim, "plus.set", A, { field: "tagColor", value: "ff880080" }),
			"INVALID_PAYLOAD"
		);
		rejected(
			await run(sim, "plus.set", A, { field: "trailType", value: 9 }),
			"INVALID_PAYLOAD"
		);
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body).toMatchObject({
			chatPrefixColor: "8CC152",
			customTitle: "The Boss",
			customTitleColor: "FF8800",
			targetHudColor: "ABCDEF80",
			trailColor: "00FF00",
			trailType: 2,
		});
		const settings = (await section(sim, A, "settings")) as Record<
			string,
			unknown
		>;
		expect(settings.targetHudColor).toBe("ABCDEF80");
	});

	test("old colours without their leading zeros are whole in the section", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					chatPrefixColor: "#ff",
					customTitleColor: "FF00",
					"gameSettings.targetHudColor": "0xff00",
					trailColor: "",
				},
			}
		);
		expect(await section(sim, A, "plus")).toMatchObject({
			chatPrefixColor: "0000FF",
			customTitleColor: "00FF00",
			targetHudColor: "00FF00",
			trailColor: "",
		});
	});

	test("target HUD status: the picks, who may use Founder, and the fallback (#372)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const status = async () =>
			PlusSectionSchema.parse(await section(sim, A, "plus")).targetHudStatus;
		const set = (value: number) =>
			run(sim, "plus.set", A, { field: "hudStatus", value });
		rejected(await set(1), "PLUS_REQUIRED");
		await givePlus(A);
		expect(await status()).toBe(0);
		ok(await set(2));
		expect(await status()).toBe(2);
		rejected(await set(9), "INVALID_PAYLOAD");
		// Founder is the site owner's.
		rejected(await set(3), "INVALID_VALUE");
		expect(await status()).toBe(2);
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		await UserModel.updateOne({ _id: profile?.userId }, { role: "root" });
		ok(await set(3));
		expect(await status()).toBe(3);
		// Without the role, the stored pick shows the worn title again.
		await UserModel.updateOne({ _id: profile?.userId }, { role: "user" });
		await ProfileModel.updateOne(
			{ steamId: A },
			{ customTitleColor: "FF8800" }
		);
		expect(await status()).toBe(0);
	});

	test("rainbow chat colours: a switch each, 0 or 1 in the section (#168)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		const set = (field: string, value: unknown) =>
			run(sim, "plus.set", A, { field, value });
		rejected(await set("rainbowName", 1), "PLUS_REQUIRED");
		await givePlus(A);
		expect(await section(sim, A, "plus")).toMatchObject({
			chatRainbowMessage: 0,
			chatRainbowName: 0,
			chatRainbowTag: 0,
		});
		const named = ok<{ applied: string[] }>(await set("rainbowName", 1));
		expect(named.applied).toEqual(["chatRainbowName"]);
		ok(await set("rainbowMessage", 1));
		ok(await set("rainbowMessage", 0));
		rejected(await set("rainbowTag", 2), "INVALID_PAYLOAD");
		expect(await section(sim, A, "plus")).toMatchObject({
			chatRainbowMessage: 0,
			chatRainbowName: 1,
			chatRainbowTag: 0,
		});
		const profile = await ProfileModel.findOne({ steamId: A }).lean();
		expect(profile).toMatchObject({
			chatRainbowMessage: false,
			chatRainbowName: true,
		});
	});

	test("the section carries the tags of each team and the join message", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		expect(await section(sim, A, "plus")).toMatchObject({
			customTitleBlu: "",
			customTitleBluColor: "",
			customTitleRed: "",
			customTitleRedColor: "",
			joinMessage: "",
		});
		const saved = {
			customTitleBlu: "Blu Boss",
			customTitleBluColor: "0000FF",
			customTitleRed: "Red Boss",
			customTitleRedColor: "FF0000",
			joinMessage: "{name} has arrived",
		};
		await ProfileModel.updateOne({ steamId: A }, { $set: saved });
		expect(await section(sim, A, "plus")).toMatchObject(saved);
	});

	test("a stored join message that chat may not show stays out", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { joinMessage: "I have arrived" } }
		);
		expect(await section(sim, A, "plus")).toMatchObject({ joinMessage: "" });
	});

	test("lost trails: one point, apply-to-all, special and allow-lists", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "all",
				value: LOST_TRAIL_PARTICLES[3],
			})
		);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "back",
				value: "Random",
			})
		);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "special",
				value: LOST_TRAIL_SPECIAL[0],
			})
		);
		rejected(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "special",
				value: LOST_TRAIL_PARTICLES[0],
			}),
			"INVALID_VALUE"
		);
		rejected(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "lFoot",
				value: "explosion_nuke",
			}),
			"INVALID_VALUE"
		);
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body.lostTrails).toEqual({
			back: "Random",
			head: LOST_TRAIL_PARTICLES[3],
			lFoot: LOST_TRAIL_PARTICLES[3],
			lHand: LOST_TRAIL_PARTICLES[3],
			rFoot: LOST_TRAIL_PARTICLES[3],
			rHand: LOST_TRAIL_PARTICLES[3],
			special: LOST_TRAIL_SPECIAL[0],
		});
	});

	test("without Titan+: hat effects, Random and off are saved, the rest is not (#1817)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		ok(await run(sim, "plus.set", A, trail("all", HAT)));
		ok(await run(sim, "plus.set", A, trail("lFoot", HAT_LAST)));
		ok(await run(sim, "plus.set", A, trail("back", "Random")));
		ok(await run(sim, "plus.set", A, trail("rHand", "")));
		ok(await run(sim, "plus.set", A, trail("special", "")));
		const refused = async (locked: ReturnType<typeof trail>) =>
			rejected(await run(sim, "plus.set", A, locked), "PLUS_REQUIRED");
		await refused(trail("lFoot", TAUNT));
		await refused(trail("all", TAUNT));
		await refused(trail("special", LOST_TRAIL_SPECIAL[0]));
		await refused(trail("special", "Random"));
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body.lostTrails).toEqual({
			back: "Random",
			head: HAT,
			lFoot: HAT_LAST,
			lHand: HAT,
			rFoot: HAT,
			rHand: "",
			special: "",
		});
	});

	test("the saved choice stays when Titan+ ends (#1817)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		ok(await run(sim, "plus.set", A, trail("all", TAUNT)));
		ok(await run(sim, "plus.set", A, trail("special", LOST_TRAIL_SPECIAL[0])));
		await givePlus(A, -1);
		ok(await run(sim, "plus.set", A, trail("lFoot", HAT)));
		const body = PlusSectionSchema.parse(await section(sim, A, "plus"));
		expect(body.lostTrails).toMatchObject({
			lFoot: HAT,
			rFoot: TAUNT,
			special: LOST_TRAIL_SPECIAL[0],
		});
	});

	test("copy without Titan+ leaves the taunt effects out (#1817)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await givePlus(B);
		ok(await run(sim, "plus.set", B, trail("all", TAUNT)));
		rejected(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: B }),
			"PLUS_REQUIRED"
		);
		ok(await run(sim, "plus.set", A, trail("lFoot", HAT_LAST)));
		ok(await run(sim, "plus.set", B, trail("rFoot", HAT)));
		ok(await run(sim, "plus.set", B, trail("back", "Random")));
		const r = ok<{ applied: string[]; lostTrails: Record<string, string> }>(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: B })
		);
		expect(r.applied).toEqual(["lostTrails.rFoot", "lostTrails.back"]);
		expect(r.lostTrails).toEqual({
			back: "Random",
			head: "",
			lFoot: HAT_LAST,
			lHand: "",
			rFoot: HAT,
			rHand: "",
			special: "",
		});
	});

	test("last-write-wins against Profile.plusUpdatedAt (website edit newer)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		await givePlus(A);
		await ProfileModel.updateOne(
			{ steamId: A },
			{
				$set: {
					customTitle: "Website",
					"plusUpdatedAt.customTitle": new Date(Date.now() + 60_000),
				},
			}
		);
		const r = ok<{ applied: string[]; ignored: string[] }>(
			await run(sim, "plus.set", A, { field: "tag", value: "Game" })
		);
		expect(r).toEqual({ applied: [], ignored: ["customTitle"] });
		const p = await ProfileModel.findOne({ steamId: A }).lean();
		expect(p?.customTitle).toBe("Website");
	});

	test("copy takes the six particle points of a present player", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		await givePlus(A);
		await givePlus(B);
		ok(
			await run(sim, "plus.set", B, {
				field: "lostTrail",
				point: "all",
				value: LOST_TRAIL_PARTICLES[7],
			})
		);
		ok(
			await run(sim, "plus.set", A, {
				field: "lostTrail",
				point: "special",
				value: LOST_TRAIL_SPECIAL[1],
			})
		);
		const r = ok<{ lostTrails: Record<string, string> }>(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: B })
		);
		expect(r.lostTrails.lFoot).toBe(LOST_TRAIL_PARTICLES[7]);
		expect(r.lostTrails.back).toBe(LOST_TRAIL_PARTICLES[7]);
		expect(r.lostTrails.head).toBe(LOST_TRAIL_PARTICLES[7]);
		expect(r.lostTrails.special).toBe(LOST_TRAIL_SPECIAL[1]);
		rejected(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: A }),
			"INVALID_TARGET"
		);
		rejected(
			await run(sim, "plus.lostTrails.copy", A, { fromSteamId: C }),
			"NOT_PRESENT"
		);
	});
});
