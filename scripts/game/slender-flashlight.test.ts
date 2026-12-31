// The console line that gives a Slender Fortress flashlight its light back (#6318) is the same in the message, in the
// mode's help menu and in the docs. `bun run game:test`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

const FIX = "r_dynamic 1; r_maxdlights 32";
const KEEP = "lighting=high";
const CONTROLS = /"SF2 Help Controls Description"\n\t\{\n(?<texts>[^}]*)\}/u;

test("a dark flashlight is explained in the same words everywhere", () => {
	expect(
		read("game/tf/addons/sourcemod/scripting/titan-chat/slender_light.sp")
	).toContain(`#define LIGHT_FIX "${FIX}"`);

	const help =
		CONTROLS.exec(read("game/tf/addons/sourcemod/translations/sf2.phrases.txt"))
			?.groups?.texts ?? "";
	const languages = help.trim().split("\n");
	expect(languages).toHaveLength(5);
	for (const text of languages) {
		expect(text).toContain(FIX);
		expect(text).toContain(KEEP);
	}

	const docs = read("apps/fumadocs/content/docs/servers/game-modes.mdx");
	expect(docs).toContain(FIX);
	expect(docs).toContain(KEEP);
});
