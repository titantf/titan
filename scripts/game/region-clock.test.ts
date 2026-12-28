// The boosts in !today follow the clock of the server's region, which the website
// sends (titantf/titan#4039). The game machines themselves run in UTC.
// `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const BOOSTS = readFileSync(
	join(
		import.meta.dir,
		"../../game/tf/addons/sourcemod/scripting/titan-players/events_boosts.sp"
	),
	"utf8"
);

test("the boost lines never read the machine's own time zone", () => {
	expect(BOOSTS).toContain(
		'TitanAPI_GetServerInt("boosts.time.offsetSeconds", offset)'
	);
	expect(BOOSTS).toContain("Titan_UtcParts(GetTime() + offset,");
	expect(BOOSTS).not.toContain("FormatTime(buffer");
	expect(BOOSTS).not.toContain("FormatTime(out");
});
