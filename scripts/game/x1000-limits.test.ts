// Numbers of x1000 that TF2 cannot hold or send (titantf/titan#3433, #3434, #3435): the parts of tf2x1000 and tf2x10 that
// keep them right. The maths are in tests/test-tf2x1000-limits.sp, the server test is game/tests/x1000-limits.sh.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PLUGINS = join(import.meta.dir, "..", "..", "game", "server", "plugins");
const read = (rel: string) =>
	readFileSync(join(PLUGINS, rel), "utf8").replaceAll("\r\n", "\n");

const x1000 = read("tf2x1000.sp");
const x10 = read("tf2x10.sp");
const CLIP_BY_BYTE = /SetEntProp\([^\n]*Prop_Send, "m_iClip1"/u;

/** The function that starts with `start`, to its last line. */
function block(text: string, start: string) {
	const from = text.indexOf(start);
	expect(from, start).toBeGreaterThan(-1);
	return text.slice(from, text.indexOf("\n}\n", from));
}

describe("x1000 numbers above TF2's own", () => {
	test("only crits.sp writes TF2's count of crits (#3433)", () => {
		expect(x1000).not.toContain("m_iRevengeCrits");
		expect(x1000.match(/Crits_Give\(/gu)?.length).toBe(3);
		expect(block(x1000, "public Action OnPlayerRunCmd(")).toContain(
			"Crits_Think("
		);
		// a round end must not make the crits a player still has look like new ones
		expect(block(x1000, "void ResetVariables(")).not.toContain("Crits_Reset");
	});

	test("the clip is fitted from what TF2 filled it for (#3434)", () => {
		const event = block(x1000, "public Action OnPostInventoryApplication(");
		const before = event.indexOf("Clips_Factor(");
		const stats = event.indexOf("ApplyAllItemStats(");
		expect(before).toBeGreaterThan(-1);
		expect(stats).toBeGreaterThan(before);
		expect(event.indexOf("Clips_Fit(")).toBeGreaterThan(stats);

		const item = block(x10, "public int TF2Items_OnGiveNamedItem_Post(");
		expect(item.indexOf("Clips_Factor(")).toBeGreaterThan(-1);
		expect(item.indexOf("Clips_Factor(")).toBeLessThan(
			item.indexOf("TF2Attrib_SetByName(")
		);
		expect(item.indexOf("Clips_Fit(")).toBeGreaterThan(
			item.lastIndexOf("TF2Attrib_SetByName(")
		);
	});

	test("no clip is written with Prop_Send, which keeps one byte of it (#3434)", () => {
		for (const text of [x1000, x10, read("tf2x1000/clips.sp")]) {
			expect(text).not.toMatch(CLIP_BY_BYTE);
		}
	});

	test("the server keeps the real damage, the players get a copy that fits (#3435)", () => {
		const hurt = read("tf2x1000/hurt.sp");
		expect(x1000).toContain("\n\tHurt_Start();\n");
		expect(hurt).toContain("copy.FireToClient(client);");
		expect(hurt).toContain("event.BroadcastDisabled = true;");
		expect(hurt).not.toContain("event.SetInt(");
	});
});
