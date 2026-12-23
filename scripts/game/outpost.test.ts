// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the rule it pins
// The Outpost in game (#1372, #1379): the menus and `!trade` of titan-items and
// the Titan+ trade ads. There is no SourcePawn VM in CI, so these are source
// pins, as in parity.test.ts; the answers of the API are tested in
// apps/server/src/services/game/outpost.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	OutpostListItem,
	OutpostListingResponse,
	OutpostListQuery,
} from "../../packages/game-contract/src";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (path: string) => readFileSync(join(SCRIPTING, path), "utf8");

const main = read("titan-items.sp");
const list = read("titan-items/outpost.sp");
const details = read("titan-items/outpost_details.sp");
const ads = read("titan-items/outpost_ads.sp");

const define = (source: string, name: string): string =>
	source.match(new RegExp(`#define ${name} "?([\\d.]+)`, "u"))?.[1] ?? "";

describe("!outpost", () => {
	test("opens from its command, the store hub and !today", () => {
		expect(list).toContain('RegConsoleCmd("sm_outpost", Command_Outpost');
		expect(read("titan-items/store.sp")).toContain("|sm_outpost|");
		const today = read("titan-players/today.sp");
		expect(today).toContain('AddItem("outpost"');
		expect(today).toContain('FakeClientCommand(client, "sm_outpost")');
	});

	test("asks only what the API accepts", () => {
		const query = {
			here: "1",
			kind: "tf2",
			limit: define(ads, "OUTPOST_AD_LISTINGS"),
			width: define(list, "OUTPOST_WIDTH"),
		};
		expect(OutpostListQuery.safeParse(query).success).toBe(true);
		const width = define(ads, "OUTPOST_AD_WIDTH");
		expect(OutpostListQuery.safeParse({ width }).success).toBe(true);
		// The menu draws as many rows as the API sends without a limit.
		expect(String(OutpostListQuery.parse({}).limit)).toBe(
			define(list, "OUTPOST_ROWS")
		);
	});

	test("reads fields the API sends", () => {
		const sent = new Set([
			...Object.keys(OutpostListItem.shape),
			...Object.keys(OutpostListingResponse.shape),
		]);
		for (const source of [list, details, ads]) {
			const names = source.matchAll(
				/\b(?:listing|row)\.Get(?:String|Int)?\("(\w+)"/gu
			);
			for (const [, name = ""] of names) {
				expect([...sent, "name", "price", "quantity"]).toContain(name);
			}
		}
	});

	test("every line of the details has its action", () => {
		const drawn = details.matchAll(
			/OutpostDetails_Item\(client, panel, key, (OutpostDo_\w+)/gu
		);
		const actions = [...drawn].map(([, action]) => action);
		expect(actions).toEqual([
			"OutpostDo_Page",
			"OutpostDo_Offer",
			"OutpostDo_Profile",
			"OutpostDo_Request",
		]);
		for (const action of actions) {
			expect(details).toContain(`chosen == ${action}`);
		}
	});
});

describe("!trade", () => {
	test("opens the latest ad; trade requests keep their other names", () => {
		expect(details).toContain('RegConsoleCmd("sm_trade", Command_Trade,');
		expect(details).toContain("OutpostAds_Last(ref, sizeof(ref))");
		const requests = read("titan-items/trade.sp");
		expect(requests).not.toContain('"sm_trade"');
		expect(requests).toContain('"sm_to"');
		expect(read("titan-players/help_text.sp")).toContain('"cmd:sm_to"');
	});
});

describe("Titan+ trade ads", () => {
	test("are limited per server and per player", () => {
		expect(ads).toContain('CreateConVar("titan_items_ad_gap", "300"');
		expect(ads).toContain('CreateConVar("titan_items_ad_player_gap", "1800"');
		expect(ads).toContain("g_iServerAdNext = now + g_cvAdGap.IntValue");
		expect(ads).toContain("g_hAdNext.SetValue(steamId, now + gap)");
		expect(main).toContain("OutpostAds_OnMapStart();");
	});

	test("are for Titan+ players who left the setting on", () => {
		expect(ads).toContain('"profile.plus.active"');
		expect(ads).toContain('TitanAPI_GetSetting(client, "tradeAds", on)');
		expect(ads).toContain("BaseComm_IsClientGagged(client)");
		// Checked for the trader and for every reader.
		expect(ads.match(/OutpostAds_Wanted\((?:client|viewer)\)/gu)).toHaveLength(
			2
		);
	});
});
