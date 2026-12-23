/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { legacyContractsHref } from "@/components/contracts-hub/hub-tabs";

import { LEGACY_REDIRECTS } from "./legacy-redirects";
import {
	CONTRACTS_PATH_REDIRECTS,
	CONTRACTS_QUERY_REDIRECTS,
	CONTRACTS_TAB_PATHS,
} from "./legacy-redirects-contracts";
import { servedRoutes, sourcePattern } from "./testing/app-routes";

const routes = servedRoutes();
const served = (path: string) =>
	routes.some(({ pattern }) => pattern.test(path));

/** Where an old path goes: the first LEGACY_REDIRECTS source that matches. */
const pathTarget = (path: string) =>
	LEGACY_REDIRECTS.find(([source]) => sourcePattern(source).test(path))?.[1];

/** Where an old `/contracts?...` link goes, as Next matches `has` (`^value$`). */
const queryTarget = (query: string) => {
	const params = new URLSearchParams(query);
	return CONTRACTS_QUERY_REDIRECTS.find(({ has }) =>
		has.every(({ key, value }) => {
			const got = params.get(key);
			return got !== null && new RegExp(`^${value}$`).test(got);
		})
	)?.destination;
};

describe("old contract addresses (#62)", () => {
	test("every tab is a page the app serves", () => {
		for (const path of Object.values(CONTRACTS_TAB_PATHS)) {
			expect(served(path), path).toBe(true);
		}
		expect(served("/contracts")).toBe(true);
	});

	test("the old pages are gone, so the redirects hide nothing", () => {
		for (const path of [
			"/quests",
			"/challenges",
			"/challenges/law-modules",
			"/contracts/campaign/law-modules",
		]) {
			expect(served(path), path).toBe(false);
		}
	});

	test("the path redirects are all in LEGACY_REDIRECTS (permanent)", () => {
		const legacy = new Map(LEGACY_REDIRECTS);
		for (const [source, destination] of CONTRACTS_PATH_REDIRECTS) {
			expect(legacy.get(source), source).toBe(destination);
		}
	});

	test("the quest pool opens the Daily tab", () => {
		expect(pathTarget("/quests")).toBe("/contracts/daily");
		expect(pathTarget("/quests/12")).toBe("/contracts/daily");
	});

	test("the challenges hub and its old tabs open the Campaign tab", () => {
		for (const path of [
			"/challenges",
			"/challenge",
			"/challengefactory",
			"/challenges/sets",
		]) {
			expect(pathTarget(path), path).toBe("/contracts/campaign");
		}
	});

	test("the MvM challenge pages are campaign packs now (#1482)", () => {
		for (const path of [
			"/challenges/machine-attacks",
			"/challenges/30-waves",
		]) {
			expect(served(path), path).toBe(false);
			expect(pathTarget(path), path).toBe("/contracts/campaign");
		}
	});

	test("the community contract opens its own tab (#1504)", () => {
		expect(pathTarget("/challenges/community")).toBe("/contracts/community");
	});

	test("the LAW modules page is gone: its addresses open Contracts (#1504)", () => {
		for (const path of [
			"/contracts/campaign/law-modules",
			"/challenges/law-modules",
			"/law/modules",
		]) {
			expect(pathTarget(path), path).toBe("/contracts");
		}
	});

	test("old /contracts filters open their tab", () => {
		expect(queryTarget("kind=job")).toBe("/contracts/bounties");
		expect(queryTarget("kind=side")).toBe("/contracts/bounties");
		expect(queryTarget("kind=class")).toBe("/contracts/bounties");
		expect(queryTarget("kind=job,side,class&sort=ending")).toBe(
			"/contracts/bounties"
		);
		expect(queryTarget("view=pool")).toBe("/contracts/daily");
		expect(queryTarget("view=pool&q=airblast")).toBe("/contracts/daily");
		expect(queryTarget("kind=quest")).toBe("/contracts/daily");
		expect(queryTarget("kind=challenge")).toBe("/contracts/campaign");
	});

	test("a mix of tabs is left to the page, not to next.config", () => {
		expect(queryTarget("kind=job,quest")).toBeUndefined();
		expect(queryTarget("sort=ending")).toBeUndefined();
		expect(queryTarget("")).toBeUndefined();
	});

	test("the page sends what next.config did not catch to a tab", () => {
		expect(legacyContractsHref({})).toBeNull();
		// The public daily pool is gone (#1268): its links open Daily.
		expect(legacyContractsHref({ view: "pool" })).toBe("/contracts/daily");
		expect(legacyContractsHref({ q: "airblast", view: "pool" })).toBe(
			"/contracts/daily"
		);
		expect(legacyContractsHref({ sort: "ending" })).toBe(
			"/contracts/daily?sort=ending"
		);
		expect(legacyContractsHref({ kind: "job,quest" })).toBe("/contracts/daily");
		expect(legacyContractsHref({ kind: "job,side" })).toBe(
			"/contracts/bounties?kind=job%2Cside"
		);
	});
});
