// The in-game sponsor line (issue #99) must stay a labelled line that nobody
// reads during a fight. These checks pin those rules in titan-chat's source and
// that the longest line still fits TF2's chat. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SPONSOR_LINE_LIMITS } from "../../packages/contracts/src/sponsor-lines";

const CHAT = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-chat"
);
const SPONSOR = readFileSync(join(CHAT, "sponsor.sp"), "utf8");
/** Bytes of one TF2 chat message. */
const CHAT_BYTES = 254;
/** A colour code: \x07 and six hex digits. */
const COLOR = 7;

/** The body of a top-level function. */
function body(name: string): string {
	const start = SPONSOR.indexOf(` ${name}(`);
	const end = SPONSOR.indexOf("\n}", start);
	if (start < 0 || end < 0) {
		throw new Error(`sponsor.sp has no ${name}`);
	}
	return SPONSOR.slice(start, end);
}

describe("the sponsor line in game", () => {
	test("is printed in one place, labelled, and only out of a fight", () => {
		expect(SPONSOR.split("Titan_PrintPlain(")).toHaveLength(2);
		const loaded = body("Sponsor_OnLoaded");
		const quiet = loaded.indexOf("!Sponsor_IsQuiet(client)");
		const print = loaded.indexOf('Titan_PrintPlain(client, "%sSponsor%s ');
		expect(quiet).toBeGreaterThan(0);
		expect(print).toBeGreaterThan(quiet);
		expect(body("Sponsor_IsQuiet")).toContain(
			"s_bBetweenRounds || !IsPlayerAlive(client)"
		);
	});

	test("never goes to Titan+ members or players with tips off", () => {
		const rules = body("Sponsor_MayRead");
		expect(rules).toContain("g_Cache[client].tips");
		expect(rules).toContain("!g_Cache[client].plus");
		expect(body("Sponsor_OnLoaded")).toContain("!Sponsor_MayRead(client)");
	});

	test("the longest line fits one chat message", () => {
		const { link, sponsor, text } = SPONSOR_LINE_LIMITS;
		// "\x01<c>titan.tf |<c> " + "<c>Sponsor<c> " + "<name>: <text> " + "<c><link>"
		const tag = 1 + COLOR + "titan.tf |".length + COLOR + 1;
		const label = COLOR + "Sponsor".length + COLOR + 1;
		const words = sponsor + 2 + text + 1;
		expect(tag + label + words + COLOR + link).toBeLessThanOrEqual(CHAT_BYTES);
		expect(SPONSOR).toContain(
			`sponsor[${sponsor + 1}], text[${text + 1}], link[${link + 1}]`
		);
	});
});
