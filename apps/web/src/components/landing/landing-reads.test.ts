/// <reference types="bun" />
// The landing's reads: a failed home or server read leaves its part out
// instead of failing the page, and the switches pass through as read.
import { describe, expect, test } from "bun:test";
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import type { LegendsHunt } from "@hype/contracts/legends-hunt";

import type { HomeResponse } from "@/components/core/types";
import type { BrowserResponse } from "@/components/servers/types";

import { readLanding } from "./landing-reads";

const SWITCHES: FeatureSwitches = {
	factions: false,
	hud: true,
	missionTimes: true,
	servers: true,
};
const HOME = { stats: { totalUsers: 42 } } as HomeResponse;
const BROWSER = { servers: [] } as unknown as BrowserResponse;

const fail = () => Promise.reject(new Error("API down"));

describe("readLanding", () => {
	test("passes every answer through", async () => {
		expect(
			await readLanding({
				home: () => Promise.resolve(HOME),
				servers: () => Promise.resolve(BROWSER),
				switches: () => Promise.resolve(SWITCHES),
			})
		).toEqual({
			home: HOME,
			legends: null,
			servers: BROWSER,
			switches: SWITCHES,
		});
	});

	test("a failed home or server read is null, never a failed page", async () => {
		expect(
			await readLanding({
				home: fail,
				servers: fail,
				switches: () => Promise.resolve(SWITCHES),
			})
		).toEqual({
			home: null,
			legends: null,
			servers: null,
			switches: SWITCHES,
		});
	});

	test("the legend hunt passes through; a failed read is no strip", async () => {
		const hunt = { open: true } as unknown as LegendsHunt;
		const read = (legends: () => Promise<LegendsHunt | null>) =>
			readLanding({
				home: () => Promise.resolve(HOME),
				legends,
				servers: () => Promise.resolve(BROWSER),
				switches: () => Promise.resolve(SWITCHES),
			});
		expect((await read(() => Promise.resolve(hunt))).legends).toBe(hunt);
		expect((await read(fail)).legends).toBeNull();
	});
});
