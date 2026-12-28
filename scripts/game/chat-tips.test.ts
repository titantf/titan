// The rotating chat tips (titan-chat/tips_data.sp): a tip with an {{open:}} tag
// shows only while the site has that open, so its key must be one the bootstrap
// sends, the Refined Metal tip (#1815) needs withdrawals to be open, and the card designer tip (#897) must link
// the form. Every player command has a tip or a reason to have none (#1600):
// a new command without a tip fails here.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CARD_DESIGNER_APPLY_HREF } from "../../packages/contracts/src/card-designers";
import { TAUNTS } from "../../packages/contracts/src/taunts";
import { ApplicationsSection } from "../../packages/game-contract/src/domains/server-admin";
import { allCommands } from "./docs-gen";

const CHAT = "game/tf/addons/sourcemod/scripting/titan-chat";
const TIP_RE = /^\t"(?<tip>.*)",?$/gmu;
const OPEN_RE = /\{\{open:(?<key>[^}]*)\}\}/gu;

const TAGS_RE = /^(?:\{\{[^}]*\}\})+/u;
const MVM_TAG_RE = /\{\{(?:MVM|NORM|MA)\}\}/u;
const REFINED_RE = /refined metal/iu;
/** The tips about the short team contracts, which titan_sidequests_blocked keeps out of some modes. */
const SHORT_CONTRACT_RE = /are Team Contracts|Team contracts ask/u;
const NOT_MINI_RE = /\{\{(?:not:MINI|REG)\}\}/u;
const CMD_TAG_RE = /\{\{cmd:(?<name>[^}]*)\}\}/gu;
/** A command in a tip: `/name`, `/name (argument)`, or `name` typed in the console. */
const COMMAND_RE = /`\/?(?<name>[a-z]\w*)[^`]*`/gu;

/** The longest line chat shows whole, in bytes, with its colour codes. */
const MAX_BYTES = 240;
/** Grey, "Tip | " and white in front of each tip (Tips_Show, Tips_Format). */
const FRONT_BYTES = 21;
/** A backtick (1 byte) becomes a colour code (7 bytes). */
const COLOR_EXTRA = 6;

/** Player commands that need no tip, by reason. Keep it short: a useful command gets a tip. */
const NO_TIP: Record<string, string[]> = {
	"a dance that is not on sale yet (#1696)": TAUNTS.filter(
		({ waiting }) => waiting
	).map(({ slug }) => slug),
	"a joke": [
		"bonkme",
		"civilian",
		"emoji",
		"hug",
		"kiss",
		"like",
		"melon",
		"payrespect",
		"scareme",
		"stunme",
		"sus",
		"tilt",
		"triggered",
	],
	"a website page that `/pages` lists": [
		"calendar",
		"guilds",
		"supply",
		"worldmap",
	],
	"another command's tip shows the way": [
		"cart",
		"forum",
		"gr",
		"missions",
		"server",
		"store",
		"web",
		"welcome",
	],
	"closed while it changes to Lucky Coins (#1770)": ["jackpot", "towers"],
	"named in chat by the missions that need it (#2462)": [
		"missioninfo",
		"missionitems",
	],
	"needed only inside another menu or for one item": [
		"cqr",
		"divorce",
		"light",
		"pre",
		"reportmsg",
		"revoke",
		"rq",
	],
	"not for everyday play": [
		"ad",
		"adminmenu",
		"changename",
		"clearmotd",
		"joinblu",
		"kickadmins",
		"version",
	],
	"the same command under another name": ["bc", "donate", "emote"],
};
/** Shortcuts to one item type of the backpack (`/inv` has a tip). */
const TYPE_SHORTCUT = "Backpack items of one type";

const read = (file: string) =>
	readFileSync(join(import.meta.dir, "..", "..", CHAT, file), "utf8");
const listed = (file: string) =>
	[...read(file).matchAll(TIP_RE)].map((m) => m.groups?.tip ?? "");

const tips = listed("tips_data.sp");
const everyTip = [...tips, ...listed("tips_arcade.sp")];
const bare = (name: string) => name.replace("sm_", "");
const playerCommands = allCommands()
	.filter((c) => c.admin === null && !c.help.startsWith(TYPE_SHORTCUT))
	.map((c) => c.names.map(bare));

describe("chat tips", () => {
	test("every {{open:}} key is in the applications section", () => {
		const keys = tips.flatMap((tip) =>
			[...tip.matchAll(OPEN_RE)].map((m) => m.groups?.key ?? "")
		);
		expect(keys.length).toBeGreaterThan(0);
		for (const key of keys) {
			expect(Object.keys(ApplicationsSection.shape)).toContain(key);
		}
	});

	test("the card designer tip links the form and stops when it closes", () => {
		const calls = tips.filter((tip) => tip.includes(CARD_DESIGNER_APPLY_HREF));
		expect(calls.length).toBeGreaterThan(0);
		for (const tip of calls) {
			expect(tip).toStartWith("{{open:cardDesigner}}");
			expect(tip).toContain(`\`titan.tf${CARD_DESIGNER_APPLY_HREF}\``);
		}
	});

	test("a Refined Metal tip shows only while withdrawals are open", () => {
		const metal = tips.filter((tip) => REFINED_RE.test(tip));
		expect(metal).toHaveLength(1);
		expect(metal[0]).toStartWith("{{IDLE}}{{open:withdrawals}}");
	});

	test("every player command has a tip or a reason to have none", () => {
		const named = new Set(
			everyTip.flatMap((tip) =>
				[...tip.matchAll(COMMAND_RE)].map((m) => m.groups?.name ?? "")
			)
		);
		const skipped = new Set(Object.values(NO_TIP).flat());
		const missing = playerCommands
			.filter((names) => !names.some((n) => named.has(n) || skipped.has(n)))
			.map(([name]) => name);
		expect(playerCommands.length).toBeGreaterThan(100);
		// Add a tip to tips_data.sp, or the command to NO_TIP.
		expect(missing).toEqual([]);
	});

	test("the list of commands without a tip has no old names", () => {
		const known = new Set(playerCommands.flat());
		const old = Object.values(NO_TIP)
			.flat()
			.filter((name) => !known.has(name));
		expect(old).toEqual([]);
	});

	test("chat never cuts a tip", () => {
		const long = everyTip.filter((tip) => {
			const text = tip.replace(TAGS_RE, "");
			const colors = text.split("`").length - 1;
			return (
				Buffer.byteLength(text) + colors * COLOR_EXTRA + FRONT_BYTES > MAX_BYTES
			);
		});
		expect(long).toEqual([]);
	});

	test("Dodgeball, Deathrun and minigames get no tip about what does not come there", () => {
		const short = tips.filter((tip) => SHORT_CONTRACT_RE.test(tip));
		expect(short).toHaveLength(2);
		for (const tip of short) {
			expect(tip).toContain("{{not:TFDB}}");
			expect(tip).toContain("{{not:DR}}");
			// {{REG}} is every server but MvM and the minigame ones.
			expect(tip).toMatch(NOT_MINI_RE);
			expect(tip).not.toContain("{{MINI}}");
		}
		const oddities = tips.filter((tip) => tip.includes("oddities come up"));
		expect(oddities).toHaveLength(1);
		expect(oddities[0]).toContain("{{not:TFDB}}");
	});

	test("a tip about an MvM command shows only where the command is", () => {
		for (const name of ["chaos", "fastmode", "mvmmod", "spot", "times"]) {
			const about = tips.filter((tip) => tip.includes(`\`/${name}`));
			expect(about.length).toBeGreaterThan(0);
			for (const tip of about) {
				const tags = [...tip.matchAll(CMD_TAG_RE)].map((m) => m.groups?.name);
				expect(tags).toContain(`sm_${name}`);
				expect(tip).toMatch(MVM_TAG_RE);
			}
		}
	});
});
