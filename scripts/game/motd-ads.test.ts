// The in-game ad window (issue #953) opens between rounds only, closes when the
// next fight starts and is never a hidden page. These checks pin those rules in
// titan-players' source. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SCRIPTING } from "./plugin-deps";

const ADS = readFileSync(join(SCRIPTING, "titan-players", "ads.sp"), "utf8");

describe("the in-game ad window", () => {
	test("opens in one place, visible and named as an ad", () => {
		expect(ADS.split("Titan_ShowMOTD(")).toHaveLength(2);
		expect(ADS).toContain('Titan_ShowMOTD(client, "Advertisement", url, true)');
		expect(ADS).not.toContain("HiddenMOTD");
	});

	test("only between rounds, checked again right before it opens", () => {
		const answer = ADS.slice(ADS.indexOf("public void Ads_OnPagesQueried("));
		const check = answer.indexOf("!Ads_MayShow(client)");
		expect(check).toBeGreaterThan(0);
		expect(answer.indexOf("Titan_ShowMOTD(")).toBeGreaterThan(check);
		expect(ADS).toContain("return s_bAdsBreak && Players_IsHuman(client)");
	});

	test("closes when the next round or wave starts", () => {
		for (const event of ["teamplay_round_start", "mvm_begin_wave"]) {
			expect(ADS).toContain(`HookEvent("${event}", Event_AdsFight`);
		}
		const fight = ADS.slice(ADS.indexOf("public void Event_AdsFight("));
		expect(fight.indexOf("s_bAdsBreak = false")).toBeGreaterThan(0);
		expect(fight.indexOf("Titan_CloseMOTD(client)")).toBeGreaterThan(0);
	});

	test("never for Titan+ members, under 18s or unknown players", () => {
		expect(ADS).toContain("g_Player[client].showAds && !Plus_IsActive(client)");
		const cache = readFileSync(
			join(SCRIPTING, "titan-players", "cache.sp"),
			"utf8"
		);
		expect(cache).toContain(
			'c.showAds = Cache_Bool(client, "profile.showAds")'
		);
	});
});
