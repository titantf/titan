/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { Item, Root } from "fumadocs-core/page-tree";

import { type Operation, packMenu, unpackMenu } from "./menu-tree";

const operations = new Map<string, Operation>([
	["/docs/api/shop/list", { method: "get", title: "List the shop" }],
	["/docs/api/shop/buy", { method: "post", title: "Buy an item" }],
	[
		"/docs/api/shop/old",
		{ deprecated: true, method: "delete", title: "Old way" },
	],
	["/docs/api/forum/list", { method: "get", title: "List threads" }],
]);

const row = (url: string): Item => ({
	$id: `${url.replace("/docs/", "")}.mdx`,
	$ref: `${url.replace("/docs/", "")}.mdx`,
	description: "A long text that no menu row shows.",
	name: operations.get(url)?.title ?? url,
	type: "page",
	url,
});

const menu: Root = {
	$id: "root",
	$ref: { folder: "" },
	children: [
		row("/docs"),
		{
			$id: "api",
			$ref: { folder: "api", meta: "api/meta.json" },
			children: [
				row("/docs/api/overview"),
				{ $id: "_0", name: "Reference", type: "separator" },
				{
					$id: "api/shop",
					$ref: { folder: "api/shop" },
					children: [
						row("/docs/api/shop/list"),
						row("/docs/api/shop/buy"),
						row("/docs/api/shop/old"),
					],
					name: "Shop",
					type: "folder",
				},
				row("/docs/api/forum/list"),
			],
			defaultOpen: true,
			index: row("/docs/api"),
			name: "API",
			type: "folder",
		},
	],
	name: "Docs",
	type: "root",
};

const label = ({ deprecated, method, title }: Operation) =>
	`${title} ${method}${deprecated ? " (deprecated)" : ""}`;
const packed = packMenu(menu, ({ url }) => operations.get(url));

/** Each row of a menu in order: how deep it stands, its address and its name. */
function rowsOf(nodes: Root["children"], depth = 0): unknown[] {
	return nodes.flatMap((node) => {
		if (node.type === "folder") {
			return [
				[depth, node.$id, node.name, node.defaultOpen, node.index?.url],
				...rowsOf(node.children, depth + 1),
			];
		}
		return [[depth, node.type === "page" ? node.url : "", node.name]];
	});
}

describe("the docs menu", () => {
	test("has every row again, in the same order and folder", () => {
		const { $id, children, name, type } = unpackMenu(packed, label);
		expect({ $id, name, type }).toEqual({
			$id: "root",
			name: "Docs",
			type: "root",
		});
		expect(rowsOf(children)).toEqual([
			[0, "/docs", "/docs"],
			[0, "api", "API", true, "/docs/api"],
			[1, "/docs/api/overview", "/docs/api/overview"],
			[1, "", "Reference"],
			[1, "api/shop", "Shop", undefined, undefined],
			[2, "/docs/api/shop/list", "List the shop get"],
			[2, "/docs/api/shop/buy", "Buy an item post"],
			[2, "/docs/api/shop/old", "Old way delete (deprecated)"],
			[1, "/docs/api/forum/list", "List threads get"],
		]);
	});

	test("sends no descriptions, files or drawn labels", () => {
		const sent = JSON.stringify(packed);
		expect(sent).not.toContain("A long text");
		expect(sent).not.toContain("$ref");
		expect(sent).toContain(
			'{"base":"/docs/api/shop/","rows":[["list","List the shop","get"],["buy","Buy an item","post"],["old","Old way","delete",1]],"type":"operations"}'
		);
	});

	test("keeps the pages that are in no folder of the menu", () => {
		const withRest = packMenu(
			{ ...menu, fallback: { ...menu, $id: "fallback" } },
			({ url }) => operations.get(url)
		);
		const back = unpackMenu(withRest, label);
		expect(back.fallback?.$id).toBe("fallback");
		expect(rowsOf(back.fallback?.children ?? [])).toEqual(
			rowsOf(back.children)
		);
	});
});
