// The shop's item panel (titan-store/inspect.sp, #1104): TF2 panels never wrap,
// so the name and text go through titan/common/wrap, and a text longer than the
// panel's room is paged with key 7. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const INSPECT = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting/titan-store/inspect.sp"
);
const inspect = readFileSync(INSPECT, "utf8").replaceAll("\r\n", "\n");

const KEYS_BYTES = /#define INSPECT_KEYS_BYTES (\d+)/;
const KEY_BYTES = /#define INSPECT_KEY_BYTES (\d+)/;
const NEXT_PAGE = /case 7:\s*\{\s*Inspect_NextPage\(client\);/;

const body = (signature: string) => {
	const start = inspect.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	return inspect.slice(start, inspect.indexOf("\n}\n", start));
};
const panel = body("void Inspect_Panel(");

describe("shop item panel text", () => {
	test("the name and the text are wrapped before they are drawn", () => {
		const draw = panel.indexOf("Titan_PanelTitle(panel, title)");
		const name = panel.indexOf("Titan_WrapText(title, title");
		const text = panel.indexOf("Titan_WrapText(text, text");
		const paged = panel.indexOf("Titan_TextPage(text, room");
		expect(name).toBeGreaterThan(-1);
		expect(text).toBeGreaterThan(name);
		expect(paged).toBeGreaterThan(text);
		expect(draw).toBeGreaterThan(paged);
	});

	test("the raw text is only copied to be wrapped", () => {
		const uses = panel.split("\n").filter((l) => l.includes("description"));
		expect(uses.map((l) => l.trim())).toEqual([
			"void Inspect_Panel(int client, const char[] id, const char[] description)",
			"strcopy(text, sizeof(text), description);",
		]);
	});

	test("key 7 turns the pages", () => {
		expect(panel).toContain('"Panel more text"');
		expect(inspect).toMatch(NEXT_PAGE);
	});

	test("the room kept for the keys holds every label", () => {
		const key = Number(KEY_BYTES.exec(inspect)?.[1]);
		const labels = [
			"Add to Cart",
			"Open cart",
			"[More text 10/10]",
			"[< Back]",
			"[>]",
			"[X]",
		];
		const needed = labels.reduce((sum, l) => sum + l.length + key, 0);
		expect(Number(KEYS_BYTES.exec(inspect)?.[1])).toBeGreaterThanOrEqual(
			needed
		);
	});
});

describe("shop item panel price", () => {
	const buy = body("static void Inspect_Buy(");
	const handler = body("public int Inspect_PanelHandler(");

	test("the panel remembers the price and currency it shows", () => {
		const send = panel.indexOf("panel.Send(");
		const price = panel.indexOf(
			"s_iShownPrice[client] = Store_UnitPrice(item);"
		);
		const currency = panel.indexOf("s_iShownCurrency[client] = item.cur;");
		expect(price).toBeGreaterThan(-1);
		expect(currency).toBeGreaterThan(-1);
		expect(send).toBeGreaterThan(Math.max(price, currency));
	});

	test("every buy key checks the price on the panel first", () => {
		for (const quantity of [1, 5, 10]) {
			expect(handler).toContain(`Inspect_Buy(client, ${quantity});`);
		}
		expect(handler).not.toContain("Purchase_Start(");
	});

	test("a higher price or another currency is shown again, not charged", () => {
		expect(buy).toContain(
			"item.cur != s_iShownCurrency[client] || Store_UnitPrice(item) > s_iShownPrice[client]"
		);
		const told = buy.indexOf('"Buy price changed"');
		const redraw = buy.indexOf("Inspect_Show(");
		const stop = buy.indexOf("return;");
		const charge = buy.indexOf("Purchase_Start(");
		expect(told).toBeGreaterThan(-1);
		expect(redraw).toBeGreaterThan(told);
		expect(stop).toBeGreaterThan(redraw);
		expect(charge).toBeGreaterThan(stop);
	});
});
