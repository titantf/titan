// AFK autoplay, the view (#6999): the player's own screen turns with the bot, and
// that does not count as the player. Source pins; a live takeover writes the line
// "autoplay view" with both views. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT } from "./plugin-deps";

const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** The function that starts with `head`, up to its closing brace. */
function body(source: string, head: string): string {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start) + 2);
}

const plugin = read("titan-autoplay.sp");
const look = read("titan-autoplay/look.sp");
const drive = read("titan-autoplay/drive.sp");
const classes = read("titan-autoplay/class.sp");

describe("AFK autoplay, the view (#6999)", () => {
	test("the bot's view goes to the player's own screen each tick", () => {
		const tick = body(plugin, "public Action OnPlayerRunCmd(");
		const played = tick.indexOf("Drive_Tick(client,");
		expect(played).toBeGreaterThan(-1);
		expect(tick.indexOf("Look_Send(client);")).toBeGreaterThan(played);
		expect(body(look, "void Look_Send(")).toContain(
			"TeleportEntity(client, NULL_VECTOR, angles, NULL_VECTOR);"
		);
	});

	test("TF2's own bots get no view sent, only those of the measuring run", () => {
		const send = body(look, "void Look_Send(");
		expect(send).toContain("fake ? !Trial_Drives(client)");
		expect(send.indexOf("return;")).toBeLessThan(
			send.indexOf("TeleportEntity(")
		);
	});

	test("a turned view is not a mouse move: only the mouse itself gives control back", () => {
		const keys = body(plugin, "public void OnPlayerRunCmdPre(");
		expect(keys).toContain("Autoplay_MouseMoved(client, mouse)");
		// The angles are only for the log, after every check for the player.
		expect(keys.split("angles").length - 1).toBe(2);
		expect(keys.indexOf("Look_Own(client, angles);")).toBeGreaterThan(
			keys.lastIndexOf("Autoplay_Back(")
		);
		expect(body(plugin, "static bool Autoplay_MouseMoved(")).not.toContain(
			"angles"
		);
	});

	test("the log of a takeover shows both views", () => {
		expect(body(plugin, "static void Autoplay_Start(")).toContain(
			"Look_Begin(client);"
		);
		expect(body(plugin, "static void Autoplay_Stop(")).toContain("Look_Log(");
		expect(look).toContain('LogMessage("autoplay view %L %s: bot');
	});

	test("the view turns bit by bit, and looks along the way without an enemy", () => {
		expect(drive).toContain("Look_Turn(client, want, ");
		expect(drive).toContain("Look_Around(client, origin, eye, step,");
		// Out of sight it aims where it saw the enemy last, not through the wall.
		expect(body(classes, "static void Class_Fight(")).toContain(
			"act.at = g_Sight[client].seenPos;"
		);
	});
});
