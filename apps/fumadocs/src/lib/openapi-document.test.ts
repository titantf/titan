import { describe, expect, test } from "bun:test";
import type { Document } from "fumadocs-openapi";

import spec from "../../openapi.json";
import {
	isPublicOperation,
	operationFileName,
	operationsMarkdown,
	pickOperations,
	publicReference,
	routeTitle,
	tagTitle,
} from "./openapi-document";

const METHODS = ["delete", "get", "patch", "post", "put"];
const REF_RE = /"\$ref":"#\/components\/(?<group>\w+)\/(?<name>[^"]+)"/gu;

const sample = {
	info: { title: "Hype API", version: "1.0.0" },
	openapi: "3.1.0",
	paths: {
		"/api/admin/users": {
			get: {
				operationId: "get_api_admin_users",
				tags: ["admin"],
				"x-required-role": "admin",
			},
		},
		"/api/game/v1/events": {
			post: {
				operationId: "post_api_game_v1_events",
				tags: ["game"],
				"x-required-role": "game-server",
			},
		},
		"/api/market/listings": {
			get: {
				operationId: "get_api_market_listings",
				summary: "List listings",
				tags: ["market"],
			},
			post: {
				operationId: "post_api_market_listings",
				tags: ["market"],
				"x-required-role": "user",
			},
		},
		"/api/tradebot/offers": {
			get: {
				operationId: "get_api_tradebot_offers",
				tags: ["tradebot"],
				"x-required-role": "tradebot",
			},
		},
	},
} as unknown as Document;

const operationsOf = (doc: Document) =>
	Object.entries(doc.paths ?? {}).flatMap(([path, item]) =>
		Object.entries(item ?? {})
			.filter(([key]) => METHODS.includes(key))
			.map(([method, op]) => ({
				method,
				op: op as Record<string, unknown>,
				path,
			}))
	);

describe("publicReference", () => {
	const doc = publicReference(sample, "https://titan.tf");

	test("keeps open, player and game server routes, drops staff and service routes", () => {
		expect(Object.keys(doc.paths ?? {}).sort()).toEqual([
			"/api/game/v1/events",
			"/api/market/listings",
		]);
		expect(
			Object.keys(doc.paths?.["/api/market/listings"] ?? {}).sort()
		).toEqual(["get", "post"]);
	});

	test("gives every operation a title, names tags and sets the server", () => {
		const post = doc.paths?.["/api/market/listings"]?.post as {
			summary?: string;
		};
		expect(post.summary).toBe("/market/listings");
		const get = doc.paths?.["/api/market/listings"]?.get as {
			summary?: string;
		};
		expect(get.summary).toBe("List listings");
		expect(doc.tags as unknown[]).toEqual([
			{ name: "game", "x-displayName": "Game" },
			{ name: "market", "x-displayName": "Market" },
		]);
		expect(doc.servers).toEqual([{ url: "https://titan.tf" }]);
	});

	test("does not change the input document", () => {
		expect(sample.servers).toBeUndefined();
		expect(Object.keys(sample.paths ?? {})).toHaveLength(4);
	});
});

describe("helpers", () => {
	test("isPublicOperation", () => {
		expect(isPublicOperation({})).toBe(true);
		expect(isPublicOperation({ "x-required-role": "user" })).toBe(true);
		expect(isPublicOperation({ "x-required-role": "app" })).toBe(true);
		expect(isPublicOperation({ "x-required-role": "game-server" })).toBe(true);
		for (const role of [
			"mod",
			"admin",
			"root",
			"tradebot",
			"discord-bot",
			"ci",
		]) {
			expect(isPublicOperation({ "x-required-role": role })).toBe(false);
		}
	});

	test("tagTitle and routeTitle", () => {
		expect(tagTitle("secret-santa")).toBe("Secret Santa");
		expect(tagTitle("player-contracts")).toBe("Player contracts");
		expect(tagTitle("social")).toBe("Social");
		expect(tagTitle("hud")).toBe("HUD");
		expect(tagTitle("tf2-data")).toBe("TF2 data");
		expect(routeTitle("/api/market/listings/{id}")).toBe(
			"/market/listings/{id}"
		);
		expect(routeTitle("/apiary")).toBe("/apiary");
	});

	test("operationFileName drops the api and tag parts", () => {
		expect(operationFileName("get_api_market_listings", "market")).toBe(
			"get-listings"
		);
		expect(operationFileName("get_api_market", "market")).toBe("get");
		expect(
			operationFileName("post_api_secret_santa_join", "secret-santa")
		).toBe("post-join");
		expect(operationFileName("get_api_marketplace_x", "market")).toBe(
			"get-marketplace-x"
		);
		expect(operationFileName("get_api_market_events_batch_2", "market")).toBe(
			"get-events-batch-2"
		);
	});

	test("pickOperations keeps only the page's operations", () => {
		const picked = pickOperations(sample, [
			{ method: "post", path: "/api/market/listings" },
		]);
		expect(Object.keys(picked.paths ?? {})).toEqual(["/api/market/listings"]);
		expect(Object.keys(picked.paths?.["/api/market/listings"] ?? {})).toEqual([
			"post",
		]);
		expect(picked.info).toEqual(sample.info);
	});

	test("operationsMarkdown", () => {
		const items = [{ method: "get" as const, path: "/api/market/listings" }];
		expect(operationsMarkdown(sample, items, { brief: true })).toBe(
			"`GET /api/market/listings`"
		);
		expect(operationsMarkdown(sample, items)).toContain(
			'"operationId": "get_api_market_listings"'
		);
	});
});

describe("the committed document (openapi.json)", () => {
	const doc = publicReference(spec as unknown as Document, "https://titan.tf");
	const operations = operationsOf(doc);

	test("has public operations and no staff or service routes", () => {
		expect(operations.length).toBeGreaterThan(100);
		for (const { op } of operations) {
			expect(isPublicOperation(op)).toBe(true);
		}
	});

	test("gives every reference page a distinct file name in its tag folder", () => {
		const names = operations.map(({ op }) => {
			const tag = (op.tags as string[] | undefined)?.[0] ?? "unknown";
			return `${tag}/${operationFileName(String(op.operationId), tag)}`;
		});
		expect(new Set(names).size).toBe(names.length);
	});

	test("keeps no $ref into schemas a cut-down page would lose", () => {
		const text = JSON.stringify(doc.paths);
		const refs = [...text.matchAll(REF_RE)];
		const components = doc.components as
			| Record<string, Record<string, unknown>>
			| undefined;
		for (const { groups } of refs) {
			const { group = "", name = "" } = groups ?? {};
			expect(components?.[group]?.[name]).toBeDefined();
		}
	});
});
