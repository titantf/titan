// Source pins (issue #4772): lines in game that depend on the staff flags or on
// a gag. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
const read = (path: string): string =>
	readFileSync(join(SCRIPTING, path), "utf8").replaceAll("\r\n", "\n");

describe("staff and gags in game", () => {
	test("the spectator list leaves out admins and moderators", () => {
		const panel = read("titan-hud/panel.sp");
		expect(panel).toContain(
			'CheckCommandAccess(i, "generic_admin", ADMFLAG_GENERIC, false) || (GetUserFlagBits(i) & ADMFLAG_CUSTOM1) != 0'
		);
	});

	test("an item message asks for the gag before it is printed", () => {
		const source = read("titan-plus/fakeitem.sp");
		const gag = source.indexOf("BaseComm_IsClientGagged(client)");
		expect(gag).toBeGreaterThan(0);
		expect(gag).toBeLessThan(source.indexOf("Titan_PrintNamed(0"));
	});
});
