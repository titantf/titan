// A legend that is too big for a door or a ceiling goes down to the giant size
// (docs/game/LEGENDS.md), also one that staff gave a size of its own. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const spawn = readFileSync(
	join(
		import.meta.dir,
		"..",
		"..",
		"game/tf/addons/sourcemod/scripting/titan-legends/spawn.sp"
	),
	"utf8"
).replaceAll("\r\n", "\n");

test("a stuck legend is measured at the size it has (#3436)", () => {
	const from = spawn.indexOf("void Spawn_SizeTick(");
	expect(from).toBeGreaterThan(-1);
	const tick = spawn.slice(from, spawn.indexOf("\n}\n", from));
	expect(tick).toContain(
		'float scale = GetEntPropFloat(client, Prop_Send, "m_flModelScale");'
	);
	expect(tick).toContain(
		"Spawn_HullHits(client, 32.0, scale) && !Spawn_HullHits(client, 32.0, LEGENDS_GIANT_SCALE)"
	);
	expect(tick).not.toContain("LEGENDS_MODEL_SCALE");
});
