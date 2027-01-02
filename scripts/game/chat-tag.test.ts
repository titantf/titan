// One chat tag and titan's own wording (titantf/titan#664, #682): setup.sh
// builds titan-chattag and installs every phrase file, and the phrases only
// use colours the plugin knows. Source pins. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SLENDER } from "./slender-source";

const GAME = join(import.meta.dir, "..", "..", "game");
const read = (rel: string) => readFileSync(join(GAME, rel), "utf8");
const setup = read("server/setup.sh");
const addons = read("server/setup-addons.sh");
const plugin = read("server/plugins/titan-chattag.sp");
const OTHER_TAGS_RE = /g_sOtherTags\[\]\[\] = \{[^}]*"\[RTD\]"/u;
const PHRASES =
	/sourcemod\/translations\/\{(?<names>[a-z,-]+)\}\.phrases\.txt "\$SM\/translations\/"/u;
const COLOUR = /\{(?<name>titan[a-z0-9]*)\}/gu;
const names = PHRASES.exec(addons)?.groups?.names.split(",") ?? [];

// Lines without a tag in the old plugins: rewards, level-ups, drops, unboxes, game events, red refusals.
const PLAIN: [file: string, text: string][] = [
	[
		"titan-economy/supercharge.sp",
		"You have unlocked the final %s Supercharge XP",
	],
	["titan-economy/supercharge.sp", "You have unlocked %s Supercharge XP"],
	["titan-economy/supercharge.sp", "The next supercharge level unlocks at"],
	["titan-economy/levelup.sp", '"\\x01%s\\x07%s%s", prefix, color, tier'],
	["titan-economy/display.sp", '"\\x01", text'],
	["titan-players/found.sp", "You have %s: "],
	["titan-players/found.sp", "has sent you: "],
	["titan-supply/loot.sp", "You have %s: "],
	["titan-supply/util.sp", "has %s: "],
	["titan-supply/oddity.sp", "has earned from collecting an oddity"],
	["titan-store/globals.sp", '"\\x01%t", phrase, actorName'],
	["titan-store/reveal.sp", '"Reveal plus"'],
	["titan-store/reveal.sp", '"Reveal cheat"'],
	["titan-store/use.sp", '"Use item gone"'],
	["titan-store/use.sp", '"Use still opening"'],
	["titan-consumables/globals.sp", "has %s: "],
	["titan-consumables/slots.sp", "You cannot use this item while alive."],
	["titan-consumables/results.sp", "shared a %s with"],
	["titan-consumables/reanimate.sp", "You have successfully reanimated."],
	["titan-farm.sp", "You found a %s%s%s seed while playing!"],
	["titan-farm/actions.sp", "You harvested %s%s%s"],
	["titan-farm/actions.sp", "The harvest also dropped a"],
	["titan-seasonal/boss.sp", "Boss Defeated: "],
	["titan-missions/notices.sp", "Team Contract rewards need more players"],
	["titan-mvm/scale-wave.sp", "Robots at %d%% health"],
	["titan-hop/advert.sp", "Type %s!hop%s to join."],
	["titan-admin/ban_texts.sp", "has been struck by the ban hammer"],
	["titan-server/version.sp", "A mandatory server patch has been released"],
	[
		"include/titan/common/complete.inc",
		'"%s", text);\n\tLogMessage("Goal reached',
	],
	["include/titan/common/complete.inc", "Your points for '%s' are saved."],
	["include/titan/common/complete.inc", "The server is slow. '%s' is saved"],
	["titan-challenges/cards.sp", "Challenge card complete: '%s'.\", name"],
	["titan-challenges/progress.sp", "The server counted fewer points for "],
	["titan-challenges/reward_limit.sp", "No reward for this contract: "],
	["titan-contracts/progress.sp", "is ready to turn in."],
	["titan-contracts/progress.sp", "Bonus done for "],
	["titan-quests/group.sp", "is full. You earned %s."],
	["titan-economy/round.sp", "You earned "],
	["titan-hunt/claim.sp", "You found the %s%s%s!"],
	["titan-hunt/ground.sp", "picked up the %s%s%s!"],
	["titan-mvm/rating.sp", "Your rating bonus: "],
	["titan-mvm/ma-bonus.sp", "took the buff briefcase: "],
	["titan-mvm/chaos.sp", "Chaos: the robots rolled "],
	["titan-players/winrun.sp", "C_WHITE, text"],
	["titan-supply/boostdrop.sp", "This supply drop comes from"],
	["titan-deathrun/records.sp", "Your time is %s."],
	["titan-admin/strike.sp", "You got a strike from staff: "],
	["titan-chat/couples_events.sp", "just got married!"],
	["titan-chat/discord_advert.sp", "Enjoying Titan?"],
	["titan-legends/escort.sp", "is down!"],
	["titan-mvm/times.sp", "This run is not ranked: "],
	["titan-autoplay.sp", "Welcome back! You have control again."],
];
// Answers to a command or a menu, refusals and errors.
const TAGGED: [file: string, text: string][] = [
	["titan-economy/wallet.sp", "Wallet Balance: "],
	["titan-store/menus_search.sp", '"Shop search help"'],
	["titan-admin/plus.sp", "Your Titan Plus subscription will end on"],
];
const CALL = /\b(?<name>[A-Z]\w*(?:Print|Reply)\w*|(?:Print|Reply)\w*)\(/gu;
const COMMENT = /^\s*(?:\/\/|\/?\*).*$/gmu;
const UNTAGGED_CALLS = [
	"PrintToChat",
	"PrintToChatAll",
	"Titan_PrintPlain",
	"Titan_PrintPlainAll",
	"Titan_PrintNamed",
	"Titan_PrintLine",
];
const NOT_CHAT = /^(?:PrintCenter|PrintHint|Log)/u;
const TAG = /(?<!TITAN_COLOR)_TAG(?:_PLAIN)?\b|titan\.tf \|/u;

/** Every chat call with this text (not the hint, centre or log line): the function and the statement. */
function calls(file: string, text: string) {
	const source = read(`tf/addons/sourcemod/scripting/${file}`).replace(
		COMMENT,
		""
	);
	const found: { name: string; statement: string }[] = [];
	for (
		let at = source.indexOf(text);
		at !== -1;
		at = source.indexOf(text, at + 1)
	) {
		const call = [...source.slice(0, at).matchAll(CALL)].at(-1);
		const start = call?.index ?? at;
		found.push({
			name: call?.groups?.name ?? "",
			statement: source.slice(start, source.indexOf(");", at)),
		});
	}
	return found.filter(({ name }) => !NOT_CHAT.test(name));
}

/** A trade chat phrase without the tag the plugin takes off. */
const TRADE_PHRASE =
	/^\t\t"[a-z]{2}"\t+"(?!\{dodgerblue\}\[%s\] |[^:"]+: sm_)/u;

describe("only lines that had a tag have one", () => {
	for (const [file, text] of PLAIN) {
		test(`no tag: ${file} "${text}"`, () => {
			const found = calls(file, text);
			expect(found.length).toBeGreaterThan(0);
			for (const { name, statement } of found) {
				expect(UNTAGGED_CALLS).toContain(name);
				expect(statement).not.toMatch(TAG);
			}
		});
	}

	for (const [file, text] of TAGGED) {
		test(`tag: ${file} "${text}"`, () => {
			const [line] = calls(file, text);
			expect(
				line?.name === "Titan_PrintToChat" || TAG.test(line?.statement ?? "")
			).toBe(true);
		});
	}

	test("the helpers for lines without a tag write none", () => {
		const chat = read(
			"tf/addons/sourcemod/scripting/include/titan/common/chat.inc"
		);
		for (const name of [
			"Titan_PrintPlain",
			"Titan_PrintPlainAll",
			"Titan_PrintNamed",
			"Titan_PrintRemote",
		]) {
			const start = chat.indexOf(`stock void ${name}(`);
			expect(start).toBeGreaterThan(0);
			expect(chat.slice(start, chat.indexOf("\n}", start))).not.toMatch(TAG);
		}
	});

	test("titan-chattag leaves a line without a tag alone", () => {
		expect(plugin).toContain(
			"\t// Nothing to tag (SayText2 without a tag can be a player's words): only an end colour may go.\n\tbool asIs = body == 0 && ("
		);
		expect(plugin).toContain(
			"if (asIs)\n\t{\n\t\tstrcopy(result, sizeof(result), line.data[start]);"
		);
		// The {titan...} colours of a phrase are sent again, without the tag.
		const plain = plugin.slice(
			plugin.indexOf("else if (body == 0)\n"),
			plugin.indexOf("\telse\n")
		);
		expect(plain).toContain("StrCat(result, sizeof(result), text);");
		expect(plain).not.toMatch(TAG);
	});

	// "Season Lvl 114FFFFFF" (#1127): the game prints a hex colour that ends a line as text.
	test("titan-chattag drops a hex colour at the end of every chat line", () => {
		expect(plugin).toContain("\tDropEndColour(result);\n\tCut(result, room);");
		const colours = read("server/plugins/titan-chattag/text.sp");
		const drop = colours.slice(colours.indexOf("void DropEndColour("));
		expect(drop).toContain("text[at] == 0x07 || text[at] == 0x08");
		expect(drop).toContain("if (end > 0)");
	});
});

// Centre text vanished after about a second (#1099): sm_csay, supply drops, map votes.
describe("centre text stays up", () => {
	test("titan-chattag keeps every centre line and sends it again until the hold ends", () => {
		expect(plugin).toContain("#define CENTRE_HOLD 6.0");
		expect(plugin).toContain(
			"CreateTimer(CENTRE_REPEAT, Timer_Centre, _, TIMER_REPEAT);"
		);
		const hook = plugin.slice(
			plugin.indexOf("public Action OnChatMessage("),
			plugin.indexOf("void Frame_Send()")
		);
		// Held before the early return, so a centre line without a tag is held too.
		expect(
			hook.indexOf("Centre_Hold(line, players, playersNum);")
		).toBeGreaterThan(-1);
		expect(
			hook.indexOf("Centre_Hold(line, players, playersNum);")
		).toBeLessThan(hook.indexOf("return Plugin_Continue;\n\t}\n\tline.flags"));
	});

	test("an empty centre line ends the hold, and repeats skip the plugin's own hook", () => {
		const hold = plugin.slice(
			plugin.indexOf("void Centre_Hold("),
			plugin.indexOf("public Action Timer_Centre(")
		);
		expect(hold).toContain("line.data[at] == '\\0' ? 0.0");
		const timer = plugin.slice(plugin.indexOf("public Action Timer_Centre("));
		expect(timer).toContain("g_bSending = true;");
		expect(timer).toContain("g_bSending = false;");
	});

	test("sm_csay is stock basechat again, held like every centre line", () => {
		expect(
			existsSync(
				join(GAME, "tf/addons/sourcemod/scripting/titan-admin/csay.sp")
			)
		).toBe(false);
		expect(read("tf/addons/sourcemod/scripting/titan-admin.sp")).not.toContain(
			"Csay_Init"
		);
	});
});

describe("chat tag and wording", () => {
	test("setup.sh always builds titan-chattag", () => {
		expect(setup).toContain("own=(titan-mapfetch titan-chattag)");
	});

	test("setup installs the phrases, and the stock copy keeps them", () => {
		expect(names).toContain("nominations");
		expect(names).toContain("rockthevote");
		expect(names).toContain("ultimate-mapchooser");
		// The texts of our own plugins, with the language folders (#2055).
		expect(addons).toContain(
			'for p in "$texts"/titan-*.phrases.txt "$texts"/*/titan-*.phrases.txt; do'
		);
		expect(setup).toContain(
			'cp -rn "$BUILD/sm/addons/sourcemod/translations/." "$SM/translations/"'
		);
	});

	test("every colour in the phrases is one titan-chattag turns into a colour", () => {
		let found = 0;
		for (const name of names) {
			const text = read(`tf/addons/sourcemod/translations/${name}.phrases.txt`);
			for (const match of text.matchAll(COLOUR)) {
				expect(plugin).toContain(`{"${match.groups?.name}", "`);
				found += 1;
			}
		}
		expect(found).toBeGreaterThan(0);
	});
});

// Old tags in titan's own plugins (#664): answers use TITAN_TAG_PLAIN or TITAN_TAG instead.
const OLD_TAG = /"(?:\\x0\d)*\[(?:SM|UMC|titan|titan\.tf)\]/iu;
const SOURCE = /\.(?:sp|inc)$/u;
const UMC_TAG = /g_sTags\[\]\[\] = \{[^}]*"\[UMC\]"/u;
function sources(dir: string): string[] {
	return readdirSync(join(GAME, dir), { recursive: true, encoding: "utf8" })
		.filter((file) => SOURCE.test(file))
		.map((file) => `${dir}/${file.replaceAll("\\", "/")}`);
}

/** The Legends event has its own tag in the same colours (#1717). */
const OLD_LEGENDS_TAG = /\[Legends\]/u;
/** A credit or cash amount with the word instead of the sign: "+$5 credits!", "for %d credits". "Wave 3 credits" is no amount. */
const AMOUNT_WITH_WORD =
	/(?<!Wave )%(?:d|s)(?:\\x01|\\x07[0-9A-F]{6})? credits\b/u;
const CHAT_CALL =
	/\b(?:PrintToChat|PrintToChatAll|Titan_Print\w+|Casino_Chat\w*|Casino_Reply|ReplyToCommand)\(/u;

describe("the Legends tag and credit amounts (#1717)", () => {
	test("the tag is defined once, in the colours of the titan.tf tag", () => {
		const tag = read(
			"tf/addons/sourcemod/scripting/include/titan/common/tag.inc"
		);
		expect(tag).toContain('#define TITAN_LEGENDS_TAG_PLAIN "Legends | "');
		expect(tag).toContain(
			'#define TITAN_LEGENDS_TAG "\\x01" ... TITAN_TAG_COLOR ... TITAN_LEGENDS_TAG_PLAIN ... TITAN_TAG_TEXT_COLOR'
		);
	});

	test("no Legends line writes a tag of its own", () => {
		const files = sources("tf/addons/sourcemod/scripting/titan-legends");
		const found = files.flatMap((file) =>
			read(file)
				.split("\n")
				.filter((line) => OLD_LEGENDS_TAG.test(line))
				.map((line) => `${file}: ${line.trim()}`)
		);
		expect(found).toEqual([]);
		const text = files.map(read).join("\n");
		expect(text.split("TITAN_LEGENDS_TAG ...").length - 1).toBe(0);
		expect(text.split("TITAN_LEGENDS_TAG_PLAIN ...").length - 1).toBe(17);
	});

	test("chat writes an amount as $N, without the word credits", () => {
		const found = sources("tf/addons/sourcemod/scripting")
			.filter((file) => !file.includes("/tests/"))
			.flatMap((file) =>
				read(file)
					.split("\n")
					.filter((line) => CHAT_CALL.test(line) && AMOUNT_WITH_WORD.test(line))
					.map((line) => `${file}: ${line.trim()}`)
			);
		expect(found).toEqual([]);
	});
});

// Every line that names a player shows the name loadout (#1729), put in at one place for all plugins.
describe("player names in other plugins' lines", () => {
	const swap = read("server/plugins/titan-chattag/names.sp");
	const slender = read(`${SLENDER}/include/morecolors.inc`);

	test("titan-chattag styles them, lines with our own tag keep theirs", () => {
		expect(plugin).toContain(
			'char g_sTags[][] = {"[titan.tf]", "titan.tf |", "[titan:names]", '
		);
		expect(plugin).toContain("#define OWN_TAGS 2\n");
		expect(plugin).toContain("tag >= OWN_TAGS");
		expect(plugin).toContain(
			"else if (g_bPlainNames)\n\t\t{\n\t\t\tNames_Put(result"
		);
		expect(swap).toContain("TitanChat_StyledName(client, g_sNameStyled");
		expect(swap).toContain("IsFakeClient(client)");
	});

	test("a line without room gets plain names, never a cut one", () => {
		const put = swap.slice(
			swap.indexOf("void Names_Put("),
			swap.indexOf("void Names_Read()")
		);
		expect(put).toContain("if (strlen(line) <= room)");
		expect(put).toContain("limit -= NAMES_STEP");
		expect(put).toContain("LogMessage(");
		expect(swap).toContain(
			"Names_Letters(name) == Names_Letters(g_sNameStyled[i])"
		);
	});

	test("our plugins without titan-chat mark their lines with names", () => {
		for (const [file, line] of [
			[
				"rockthevote.sp",
				'PrintToChatAll("%s%t", TITAN_TAG_NAMES, "RTV Requested"',
			],
			[
				"gamevoting.sp",
				'PrintToChatAll("%s%t", TITAN_TAG_NAMES, phrase, voter',
			],
			[
				"mvm_speedmode/vote.sp",
				'PrintToChatAll(TITAN_TAG_NAMES ... "%N asks to',
			],
			[
				"extendmap.sp",
				'PrintToChatAll("%s%t", TITAN_TAG_NAMES, "Vote for Extend Accepted"',
			],
			[
				"votemute.sp",
				'PrintToChatAll("%s%N started a vote to %s %N.", TITAN_TAG_NAMES',
			],
			["customvotes.sp", 'PrintToChatAll("%s%s", TITAN_TAG_NAMES, line)'],
			["tradechat.sp", 'PrintToChat(client, "%s%s", TITAN_TAG_NAMES, line)'],
		] as const) {
			expect(read(`server/plugins/${file}`)).toContain(line);
		}
		expect(plugin).toContain('"[titan:names]"');
	});

	test("the tags of other plugins go from TextMsg lines only", () => {
		expect(plugin).toContain("SkipTags(text, line.id == g_TextMsg)");
		expect(plugin).toContain("others && i < sizeof(g_sOtherTags)");
		expect(plugin).toMatch(OTHER_TAGS_RE);
	});

	test("another plugin's game event gets no tag, also in a line with names (#7011)", () => {
		const tag = read(
			"tf/addons/sourcemod/scripting/include/titan/common/tag.inc"
		);
		expect(tag).toContain('#define TITAN_EVENT_MARK "\\x06\\x01"');
		// The same two colour codes, which nobody sees, in the plugins' own lines.
		expect(read("server/plugins/rtd/events.patch")).toContain(
			'+#define EVENT_MARK \t"\\x06\\x01"'
		);
		expect(read("server/plugins/aot/mark-events.sh")).toContain(
			'"&\\006\\001"'
		);
		// Only behind a tag: a player's words never count as an event.
		expect(plugin).toContain(
			"(end && strncmp(text[at], TITAN_EVENT_MARK, strlen(TITAN_EVENT_MARK)) == 0)"
		);
		expect(plugin).toContain("g_bPlainNames && !g_bEvent;");
		expect(swap).toContain("g_sPlain, g_iNameFrom");
	});

	test("the updater and a new server take our builds of the old plugins", () => {
		const updater = read("server/plugin_github.py");
		for (const name of [
			"customvotes",
			"extendmap",
			"pose",
			"preventnsfwsprays",
			"tradechat",
			"votemute",
		]) {
			expect(updater).toContain(`"${name}"`);
			expect(setup).toMatch(new RegExp(`for p in [^;]* ${name} `, "u"));
		}
	});

	test("Slender Fortress lines pass titan-chattag with a tag, the credits without", () => {
		expect(plugin).toContain('"[SF2]"');
		expect(slender).toContain(
			'StartMessageOne("SayText2", client, USERMSG_RELIABLE);'
		);
		expect(slender).toContain(
			'if(StrContains(message, "[SF2]") == -1 && StrContains(message, "== ") == -1) {'
		);
		expect(read("scripts/plugin-release.sh")).toContain("compile-sf2.sh");
		expect(read("server/plugin_github.py")).toContain('"sf2"');
	});

	test("rtv counts people towards the minimum, not bots", () => {
		const rtv = read("server/plugins/rockthevote.sp");
		expect(rtv).toContain("active + afk < g_Cvar_MinPlayers.IntValue");
		expect(rtv).not.toContain("GetClientCount(true)");
	});
});

describe("no old tag", () => {
	test("titan-chattag swaps Ultimate Mapchooser's [UMC] too, also in centre text", () => {
		expect(plugin).toMatch(UMC_TAG);
		expect(plugin).toContain("line.data[0] != HUD_PRINTCENTER");
	});

	test("titan's plugins write no [SM], [UMC] or [titan] tag", () => {
		const files = [
			...sources("tf/addons/sourcemod/scripting"),
			...sources("server/plugins"),
		]
			// Ultimate Mapchooser is vendored as released (#827): titan-chattag swaps its [UMC] and [SM] at runtime.
			.filter((file) => !file.startsWith("server/plugins/umc/"))
			// So is Dev Cmds (#1765), with its [SM].
			.filter((file) => file !== "server/plugins/sm_dev_cmds.sp")
			.filter((file) => !file.endsWith("titan-chattag.sp"));
		expect(files.length).toBeGreaterThan(50);
		const found = files.flatMap((file) =>
			read(file)
				.replace(COMMENT, "")
				.split("\n")
				.filter((line) => OLD_TAG.test(line))
				.map((line) => `${file}: ${line.trim()}`)
		);
		expect(found).toEqual([]);
	});

	test("every trade chat phrase starts with the tag the plugin takes off", () => {
		const wrong = read("tf/addons/sourcemod/translations/tradechat.phrases.txt")
			.split("\n")
			.filter((line) => TRADE_PHRASE.test(line));
		expect(wrong).toEqual([]);
	});
});
