/// <reference types="bun" />

import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { InventoryOwner } from "@hype/contracts/inventory";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
		TRUSTED_PROXY_HOPS: 1,
	},
}));
mock.module("next/headers", () => ({
	cookies: () =>
		Promise.resolve({
			get: () => undefined,
			has: () => false,
			toString: () => "",
		}),
	headers: () => Promise.resolve(new Headers()),
}));

const { collectionAlt, inventoryAlt } = await import("./inventory-alt");

const ID = "76561198000000001";
const ITEMS = `/api/inventory/users/${ID}/items`;
const COLLECTION = `/api/inventory/collection/${ID}`;
const BANS = `/api/social/profiles/${ID}/bans`;

const OPEN: InventoryOwner = {
	avatar: "",
	isOwner: false,
	maxSlots: 300,
	name: "#ff0000Heavy",
	privateInventory: false,
	privateProfile: false,
	steamId: ID,
};

const realFetch = globalThis.fetch;
/** Every address asked for, in order. */
const asked: URL[] = [];
let owner = OPEN;
let bans: { allServers: boolean; status: string }[] = [];
let refuses = false;

const answer = (url: URL): Response => {
	if (url.pathname === BANS) {
		return Response.json({ active: false, items: bans, total: bans.length });
	}
	if (refuses) {
		return Response.json(
			{ code: "FORBIDDEN", message: "This inventory is private." },
			{ status: 403 }
		);
	}
	return Response.json(
		url.pathname === ITEMS
			? { items: [], owner, pages: 7, summary: { held: 0, total: 1203 } }
			: {
					count: 214,
					owner,
					percent: 20.4,
					sections: [],
					total: 1050,
					view: url.searchParams.get("view"),
				}
	);
};

beforeEach(() => {
	asked.length = 0;
	owner = OPEN;
	bans = [];
	refuses = false;
	globalThis.fetch = ((input: RequestInfo | URL) => {
		const url = new URL(input instanceof Request ? input.url : input);
		asked.push(url);
		return Promise.resolve(answer(url));
	}) as typeof fetch;
});

afterAll(() => {
	globalThis.fetch = realFetch;
});

const paths = () => asked.map((url) => url.pathname);

/** The three texts, one after the other. */
const all = async (segment: string | undefined) => [
	await inventoryAlt(segment),
	await collectionAlt(segment, "book"),
	await collectionAlt(segment, "checklist"),
];

describe("the text for the share picture", () => {
	test("of an inventory comes from the read of the page", async () => {
		expect(await inventoryAlt(ID)).toEqual({
			alt: "Heavy's inventory on titan.tf: 1,203 items",
		});
		// Not the stacks the picture adds up, and no second page.
		expect(paths()).toEqual([ITEMS, BANS]);
		expect(Object.fromEntries(asked[0]?.searchParams ?? [])).toEqual({
			category: "Any",
			limit: "200",
			mode: "inspect",
			order: "1",
			page: "1",
		});
	});

	test("of a collection does not read the inventory", async () => {
		expect(await collectionAlt(ID, "book")).toEqual({
			alt: "Heavy's collection book on titan.tf: 214 of 1,050 items (20%)",
		});
		expect(await collectionAlt(ID, "checklist")).toEqual({
			alt: "Heavy's collection checklist on titan.tf: owns 214 of 1,050 items (20%)",
		});
		expect(paths()).toEqual([COLLECTION, BANS, COLLECTION, BANS]);
		expect(asked[0]?.searchParams.get("counts")).toBe("0");
	});

	// The owner's own read answers with the items: the text must not.
	test.each([
		["a private inventory", { privateInventory: true }],
		["a private profile", { privateProfile: true }],
	])("says nothing about %s, also to the owner", async (_, hidden) => {
		owner = { ...OPEN, ...hidden, isOwner: true };
		expect(await all(ID)).toEqual([null, null, null]);
	});

	test("says nothing about a banned player", async () => {
		bans = [{ allServers: true, status: "active" }];
		expect(await all(ID)).toEqual([null, null, null]);
	});

	test("is the usual one when the read is refused", async () => {
		refuses = true;
		expect(await all(ID)).toEqual([null, null, null]);
	});

	test("needs no read for an address that is no player", async () => {
		const texts = await Promise.all(
			[undefined, "", "me", "%E0%A4%A", "x".repeat(65)].map(all)
		);
		expect(texts.flat().filter(Boolean)).toEqual([]);
		expect(asked).toEqual([]);
	});
});
