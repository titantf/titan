import { describe, expect, test } from "bun:test";

import {
	defineList,
	flag,
	LIST_MEMORY_SCRIPT,
	oneOf,
	word,
	words,
} from "./list-memory";

const memory = (start: Record<string, string> = {}) => {
	const entries = new Map(Object.entries(start));
	return {
		entries,
		getItem: (key: string) => entries.get(key) ?? null,
		key: (index: number) => [...entries.keys()][index] ?? null,
		get length() {
			return entries.size;
		},
		setItem: (key: string, value: string) => {
			entries.set(key, value);
		},
	};
};

const list = defineList(
	"shop",
	{
		kinds: words((kind) => kind !== "gone"),
		page: oneOf([24, 48], 24),
		rarity: word((name) => name !== "gone"),
		sale: flag(),
		sort: oneOf(["new", "price"], "new"),
	},
	{ linkedBy: ["q"] }
);
const KEY = "titan.list.shop";
const link = (query: string) => list.fromLink(new URLSearchParams(query));

describe("restore", () => {
	test("what was chosen comes back, and only that is kept", () => {
		const store = memory();
		expect(list.read(store)).toEqual({});
		list.save({ kinds: ["hat", "gun"], sale: true }, store);
		list.save({ page: 48, sort: "price" }, store);
		expect(list.read(store)).toEqual({
			kinds: ["hat", "gun"],
			page: 48,
			sale: true,
			sort: "price",
		});
		list.save({ sale: false, sort: "new" }, store);
		expect(JSON.parse(store.entries.get(KEY) ?? "")).toEqual({
			kinds: "hat,gun",
			page: "48",
		});
	});

	test("choices saved before this helper carry over until one is saved here", () => {
		const older = defineList(
			"old-list",
			{ sale: flag(), sort: oneOf(["new", "price"], "new") },
			{ old: (from) => ({ sort: from.getItem("shop-sort") }) }
		);
		const store = memory({ "shop-sort": "price" });
		expect(older.read(store)).toEqual({ sort: "price" });
		older.save({ sale: true }, store);
		expect(older.read(store)).toEqual({ sale: true, sort: "price" });
		older.reset(store);
		expect(older.read(store)).toEqual({});
	});

	test("without storage the defaults show and nothing breaks", () => {
		const blocked = {
			getItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
		};
		expect(list.read(blocked)).toEqual({});
		expect(() => list.save({ sale: true }, blocked)).not.toThrow();
		expect(list.read(null)).toEqual({});
	});
});

describe("choices for one visit", () => {
	test("they show and can be reset, but are never saved", () => {
		const visited = defineList(
			"visited",
			{ sale: flag(), sort: oneOf(["new", "price"], "new") },
			{ notKept: ["sale"] }
		);
		const store = memory();
		visited.save({ sale: true, sort: "price" }, store);
		expect(visited.read(store)).toEqual({ sort: "price" });
		expect(visited.isDefault({ sale: true, sort: "new" })).toBe(false);
		expect(visited.fromLink(new URLSearchParams("sale=1"))).toEqual({
			sale: true,
		});
	});
});

describe("a link wins", () => {
	test("it gives its own view and leaves what is saved alone", () => {
		const store = memory();
		list.save({ sale: true }, store);
		expect(link("sort=price")).toEqual({ sort: "price" });
		expect(link("q=hat")).toEqual({});
		expect(list.read(store)).toEqual({ sale: true });
	});

	test("an address that says nothing about the list is no link", () => {
		expect(link("")).toBeNull();
		expect(link("ref=mail&sort=nonsense")).toBeNull();
	});
});

describe("reset", () => {
	test("it forgets every choice", () => {
		const store = memory();
		list.save({ rarity: "Unusual", sort: "price" }, store);
		expect(list.isDefault({ ...list.defaults, ...list.read(store) })).toBe(
			false
		);
		list.reset(store);
		expect(list.read(store)).toEqual({});
		expect(list.isDefault(list.defaults)).toBe(true);
	});

	test("defaults are left out of the address", () => {
		expect(list.toParams({ ...list.defaults, sort: "price" })).toEqual({
			kinds: null,
			page: null,
			rarity: null,
			sale: null,
			sort: "price",
		});
	});
});

describe("invalid values", () => {
	const cases: [string, object][] = [
		["not json", {}],
		["[1]", {}],
		["null", {}],
		['{"page":"25","sale":"yes","sort":"gone"}', {}],
		['{"rarity":"gone","sort":7}', {}],
		['{"kinds":"gone,hat,hat"}', { kinds: ["hat"] }],
	];
	test.each(cases)("%s", (raw, expected) => {
		expect(list.read(memory({ [KEY]: raw })) as object).toEqual(expected);
	});
});

describe("the script before the first paint", () => {
	const run = (saved: Record<string, string>, search = "") => {
		const added: { textContent?: string }[] = [];
		new Function("document", "localStorage", "location", LIST_MEMORY_SCRIPT)(
			{
				createElement: () => ({}),
				head: { appendChild: (node: object) => added.push(node) },
			},
			memory(saved),
			{ search }
		);
		return added[0]?.textContent ?? "";
	};

	test("hides a list with saved choices until they are back", () => {
		const css = run({ [KEY]: '{"sort":"price"}', theme: "dark" });
		expect(css).toStartWith('[data-list-memory="shop"]{visibility:hidden');
		expect(css).toContain("3s forwards");
	});

	test("does nothing for a link, the defaults or a broken entry", () => {
		expect(run({ [KEY]: '{"sort":"price"}' }, "?sort=new")).toBe("");
		expect(run({ [KEY]: "{}" })).toBe("");
		expect(run({ [KEY]: "broken" })).toBe("");
		expect(run({ 'titan.list."]x': '{"sort":"price"}' })).toBe("");
	});
});
