import { describe, expect, test } from "bun:test";

import {
	defaultFeatureFlags,
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
	type FeatureFlags,
	isFeatureFlagKey,
	overlayFeatureFlags,
	pluginsOffByFlags,
} from "./flag-registry";

describe("feature flag registry", () => {
	test("the registered flags and their defaults", () => {
		expect(FEATURE_FLAG_KEYS).toEqual([
			"challengeNow",
			"crossServerChat",
			"botOrders",
			"botWithdrawals",
			"wearLoadouts",
			"mine",
			"fishing",
			"auctions",
			"houseAuctions",
			"liveTrades",
			"bingo",
			"roulette",
			"blackjack",
			"poker",
			"crash",
			"rhythm",
			"mines",
			"plinko",
			"slide",
			"mentionSoundSkype",
			"mentionSoundTeams",
			"mentionSoundDiscord",
			"mentionSoundWhatsapp",
			"mentionSoundTelegram",
			"mentionSoundSlack",
			"mentionSoundMsn",
			"mentionSoundIcq",
			"mentionSoundSteam",
		]);
		expect(FEATURE_FLAGS.botWithdrawals.default).toBe(true);
		expect(defaultFeatureFlags()).toEqual({
			auctions: false,
			bingo: false,
			blackjack: false,
			botOrders: true,
			botWithdrawals: true,
			challengeNow: true,
			crash: false,
			crossServerChat: true,
			fishing: false,
			houseAuctions: false,
			liveTrades: false,
			mentionSoundDiscord: true,
			mentionSoundIcq: true,
			mentionSoundMsn: true,
			mentionSoundSkype: true,
			mentionSoundSlack: true,
			mentionSoundSteam: true,
			mentionSoundTeams: true,
			mentionSoundTelegram: true,
			mentionSoundWhatsapp: true,
			mine: false,
			mines: false,
			plinko: false,
			poker: false,
			rhythm: false,
			roulette: false,
			slide: false,
			wearLoadouts: true,
		});
	});

	test("an API answer overlays the defaults; anything else is ignored", () => {
		expect(overlayFeatureFlags(null)).toEqual(defaultFeatureFlags());
		expect(overlayFeatureFlags("nope")).toEqual(defaultFeatureFlags());
		expect(overlayFeatureFlags({ botWithdrawals: false, nope: true })).toEqual({
			...defaultFeatureFlags(),
			botWithdrawals: false,
		});
		expect(overlayFeatureFlags({ botWithdrawals: "no" })).toEqual(
			defaultFeatureFlags()
		);
	});

	test("a flag that is off names its game plugin, and nothing else does", () => {
		const flags = defaultFeatureFlags();
		expect(pluginsOffByFlags(flags)).toEqual([]);
		expect(pluginsOffByFlags({ ...flags, crossServerChat: false })).toEqual([]);
		expect(pluginsOffByFlags({ ...flags, wearLoadouts: false })).toEqual([
			"titan-tf2loadout",
		]);
	});

	test("a missing flag value switches no plugin off", () => {
		expect(pluginsOffByFlags({} as FeatureFlags)).toEqual([]);
	});

	test("every flag has a description", () => {
		for (const key of FEATURE_FLAG_KEYS) {
			expect(FEATURE_FLAGS[key].description.length).toBeGreaterThan(10);
		}
	});

	test("unknown keys and prototype names are not flags", () => {
		expect(isFeatureFlagKey("botWithdrawals")).toBe(true);
		expect(isFeatureFlagKey("arcade")).toBe(false);
		expect(isFeatureFlagKey("toString")).toBe(false);
		expect(isFeatureFlagKey("__proto__")).toBe(false);
		expect(isFeatureFlagKey(1)).toBe(false);
	});
});
