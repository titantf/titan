// A row of the map vote and of the nomination menu shows the map's name from the
// list (#5833). `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const core = readFileSync(
	join(import.meta.dir, "../../game/server/plugins/umc/umc-core.sp"),
	"utf8"
);

test("the map vote does not ask the game for the name of each map", () => {
	expect(core).not.toContain("GetMapDisplayName(");
	expect(core).toContain(
		'ReplaceString(template, maxlen, "{MAP}", map, false);'
	);
});
