// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Item reference gate for the SourceMod plugins (`bun run game:test`).
//
// An item reference is what the API takes as InventoryItemRef: a legacy item
// id (1-12 digits) or a StoreItem `_id` (24 hex). Items made on the new site,
// every Titanium variant granted there included, have no legacy id, so the
// plugins get 24 hex refs. "Broken Inspect Items (Titanium)" came from
// plugins that assumed digits: `/preview <ref>` only took digits, and
// titan-store / titan-consumables kept refs in 16 char buffers, which cut a
// 24 hex id short (shop inspect and the preview it runs, slot use).
// There is no SourcePawn VM in CI, so these are source pins next to
// scripts/game/compile.sh: each fails on the code before the fix.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { InventoryItemRef } from "../../packages/game-contract/src/domains/items";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (rel: string) => readFileSync(join(SCRIPTING, rel), "utf8");
const pluginFiles = (dir: string) =>
	readdirSync(join(SCRIPTING, dir))
		.filter((f) => f.endsWith(".sp"))
		.map((f) => `${dir}/${f}`);

/** A 24 hex ref plus its terminating NUL. */
const MIN_REF_BUFFER = 25;
const HEX_REF = "65a1f0c2b3d4e5f601234567";

/** `#define NAME <int>` of a plugin folder. */
function defines(files: string[]): Map<string, number> {
	const out = new Map<string, number>();
	for (const file of files) {
		for (const m of read(file).matchAll(
			/^#define\s+(?<name>\w+)\s+(?<value>\d+)\b/gmu
		)) {
			out.set(m[1] as string, Number(m[2]));
		}
	}
	return out;
}

/**
 * Every `char <name>...[size]` declaration whose name holds an item ref, with
 * the last dimension (the string length) resolved through the defines.
 */
function refBuffers(dir: string, names: RegExp) {
	const files = pluginFiles(dir);
	const consts = defines(files);
	const found: { file: string; name: string; size: number }[] = [];
	for (const file of files) {
		const decl = /\bchar\s+(?<name>\w+)(?<dims>(?:\s*\[[^\]]*\])+)/gu;
		for (const m of read(file).matchAll(decl)) {
			const name = m[1] as string;
			if (!names.test(name)) {
				continue;
			}
			const dims = [...(m[2] as string).matchAll(/\[(?<size>[^\]]*)\]/gu)];
			const last = (dims.at(-1)?.[1] ?? "").trim();
			const size = /^\d+$/u.test(last) ? Number(last) : consts.get(last);
			found.push({ file, name, size: size ?? Number.NaN });
		}
	}
	return found;
}

describe("item refs in the game plugins", () => {
	test("the API contract takes both shapes", () => {
		expect(InventoryItemRef.safeParse("12345").success).toBe(true);
		expect(InventoryItemRef.safeParse(HEX_REF).success).toBe(true);
	});

	test("titan-items /preview accepts a 24 hex StoreItem id", () => {
		const src = read("titan-items/preview.sp");
		const check = src.slice(src.indexOf("static bool Preview_IsItemRef"));
		expect(src).toContain("!Preview_IsItemRef(ref)");
		expect(check).toContain("len == 24");
		expect(check).toMatch(/c >= 'a' && c <= 'f'/u);
		expect(check).toContain("CharToLower");
		const itemsDefines = defines(pluginFiles("titan-items"));
		expect(itemsDefines.get("ITEM_ID_LEN") ?? 0).toBeGreaterThanOrEqual(
			MIN_REF_BUFFER
		);
	});

	test("titan-store keeps catalog ids whole", () => {
		const buffers = refBuffers("titan-store", /^(?:id|g_sSelected)$/u);
		expect(buffers.length).toBeGreaterThanOrEqual(5);
		for (const b of buffers) {
			expect({ ...b, ok: b.size >= MIN_REF_BUFFER }).toMatchObject({
				ok: true,
			});
		}
	});

	test("titan-consumables keeps slot refs whole", () => {
		const buffers = refBuffers(
			"titan-consumables",
			/^(?:itemRef|g_sSlotRef)$/u
		);
		expect(buffers.length).toBeGreaterThanOrEqual(2);
		for (const b of buffers) {
			expect({ ...b, ok: b.size >= MIN_REF_BUFFER }).toMatchObject({
				ok: true,
			});
		}
	});
});
