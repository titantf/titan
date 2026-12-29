// items.tradeLink: the partner's links, once.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BlockModel, FollowModel, ProfileModel } from "@hype/db";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { joined, type Oid, profileOf, resultsOf, run } from "./items.fixtures";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["GameLoadoutRoll", "LoadoutSlot"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/* -------------------------------- trade link -------------------------------- */

describe("items.tradeLink", () => {
	test("returns the partner's links once; needs an official server and a present partner", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		await ProfileModel.updateOne(
			{ steamId: B },
			{
				$set: {
					tradeUrl:
						"https://steamcommunity.com/tradeoffer/new/?partner=123&token=abcDEF12",
				},
			}
		);
		const row = sim.emit(
			"items.tradeLink",
			A,
			{ partnerSteamId: B },
			{ immediate: true }
		);
		const { responses } = await sim.flush({ concurrent: 2 });
		const results = resultsOf(sim, responses, row.seq);
		const applied = results.find((r) => r?.status === "applied");
		expect(results.filter((r) => r?.status === "applied")).toHaveLength(1);
		const link = applied?.result as { steamUrl: string; titanUrl: string };
		const pb = await ProfileModel.findOne({ steamId: B })
			.select("+secretKey")
			.lean<{
				secretKey: string;
				userId: Oid;
			}>();
		expect(link.titanUrl).toBe(
			`http://localhost:3001/trading/new?partner=${pb?.userId}&secret=${pb?.secretKey}`
		);
		expect(link.steamUrl).toContain("token=abcDEF12");

		expect(
			await run(sim, "items.tradeLink", A, { partnerSteamId: A })
		).toMatchObject({
			code: "SELF",
			status: "rejected",
		});
		// A partner who is not on this server is refused (presence of referenced players).
		const away = await run(sim, "items.tradeLink", A, { partnerSteamId: C });
		expect(["rejected", "retry"]).toContain(away?.status as string);
		expect(away?.code).toBe("NOT_PRESENT");

		// The players left the official server (a community server may not
		// supersede a live official session).
		sim.disconnect(A);
		sim.disconnect(B);
		await sim.flush();
		const community = await createSimServer(app, { trust: "community" });
		await joined(community, A, B);
		expect(
			await run(community, "items.tradeLink", A, { partnerSteamId: B })
		).toMatchObject({ code: "FORBIDDEN_TYPE", status: "rejected" });
	});

	test("the partner's Steam link obeys their Steam offer choice and blocks", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		const askerId = (await profileOf(A))?.userId;
		const partnerId = (await profileOf(B))?.userId;
		const choose = (tradeOffersSteam: string) =>
			ProfileModel.updateOne(
				{ steamId: B },
				{
					$set: {
						"settings.tradeOffersSteam": tradeOffersSteam,
						tradeUrl:
							"https://steamcommunity.com/tradeoffer/new/?partner=123&token=abcDEF12",
					},
				}
			);
		const steamUrl = async () => {
			const res = await run(sim, "items.tradeLink", A, { partnerSteamId: B });
			expect(res?.status).toBe("applied");
			const link = res?.result as { steamUrl: string; titanUrl: string };
			expect(link.titanUrl).toContain("/trading/new?");
			return link.steamUrl;
		};

		await choose("private");
		expect(await steamUrl()).toBe("");
		await choose("friends");
		expect(await steamUrl()).toBe("");
		await FollowModel.create([
			{ followeeId: partnerId, followerId: askerId },
			{ followeeId: askerId, followerId: partnerId },
		]);
		expect(await steamUrl()).toContain("token=abcDEF12");

		await choose("unlisted");
		expect(await steamUrl()).toContain("token=abcDEF12");
		await BlockModel.create({ blockedId: askerId, blockerId: partnerId });
		expect(await steamUrl()).toBe("");
		await choose("everyone");
		expect(await steamUrl()).toBe("");
	});
});
