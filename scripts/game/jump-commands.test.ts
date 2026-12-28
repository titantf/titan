// Jump maps: jse_teleport registers !goto (everybody), !send and !bring (staff), names Titan has too.
// SourceMod runs every plugin's command and tells a player without access that it is for
// admins, so a listener answers first. Static checks of the source. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TELEPORT_FILE = /#define JUMP_TELEPORT_PLUGIN "([^"]+)\.smx"/u;
const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) =>
	readFileSync(join(GAME, rel), "utf8").replaceAll("\r\n", "\n");
const plugin = (rel: string) => read(`tf/addons/sourcemod/scripting/${rel}`);

const fn = (src: string, head: string) => {
	const at = src.indexOf(head);
	expect(at, head).toBeGreaterThan(-1);
	return src.slice(at, src.indexOf("\n}\n", at));
};

test("!goto on a Jump map is jse_teleport's, for staff with a name it is Titan's", () => {
	const src = plugin("titan-admin/commands.sp");
	expect(src).toContain('AddCommandListener(Listener_JumpGoTo, "sm_goto");');
	const file = TELEPORT_FILE.exec(src)?.[1];
	expect(read("custom/hub/map-cfg/jump/jump_.cfg")).toContain(
		`sm plugins load ${file}\n`
	);
	const body = fn(src, "public Action Listener_JumpGoTo(");
	// Without `true` the flags of jse_teleport's own command count: everybody is staff.
	expect(body).toContain(
		'CheckCommandAccess(client, "sm_goto", ADMFLAG_GENERIC, true)'
	);
	expect(body.trimEnd().endsWith("return Plugin_Stop;")).toBe(true);
});

test("!bring without a name leaves the answer to jse_teleport's player menu", () => {
	const src = plugin("titan-admin/commands.sp");
	expect(fn(src, "static bool AdminCommands_JumpTeleportRuns(")).toContain(
		"FindPluginByFile(JUMP_TELEPORT_PLUGIN)"
	);
	const body = fn(src, "public Action Admin_Bring(");
	const check = body.indexOf("AdminCommands_JumpTeleportRuns()");
	expect(check).toBeGreaterThan(-1);
	expect(check).toBeLessThan(body.indexOf("Usage: !bring"));
	expect(body.slice(0, check)).toContain("args == 0");
});

test("!send opens the gifts without the refusal of jse_teleport's staff command", () => {
	const src = plugin("titan-players/gifts.sp");
	expect(src).toContain('AddCommandListener(Listener_GiftSend, "sm_send");');
	const body = fn(src, "public Action Listener_GiftSend(");
	expect(body).toContain(
		'CheckCommandAccess(client, "sm_send", ADMFLAG_GENERIC, true)'
	);
	expect(body.trimEnd().endsWith("return Plugin_Stop;")).toBe(true);
});
