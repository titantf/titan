// Slender Fortress class info (!slender > Help > Class Info): the numbers in sf2.phrases.txt must be those of
// class_stats.cfg, in every language that names them. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SM = join(import.meta.dir, "..", "..", "game/tf/addons/sourcemod");
const read = (rel: string) =>
	readFileSync(join(SM, rel), "utf8").replaceAll("\r\n", "\n");

const stats = read("configs/sf2/class_stats.cfg");
const phrases = read("translations/sf2.phrases.txt");
const TEXT = /^\s*"\w+"\s+"(?<text>.*)"$/gmu;
const PERCENT = /(?<number>\d+)%%/gu;

/** The first block after `"name"`, from its bracket to the next closing one. */
function block(source: string, name: string) {
	const start = source.indexOf(`"${name}"\n`);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n\t}", start));
}

/** How far a class is from the normal 1.0 in one setting, in percent. */
function percent(name: string, key: string) {
	const value = new RegExp(`"${key}"\\s+"([\\d.]+)"`, "u").exec(
		block(stats, name)
	)?.[1];
	return Math.round(Math.abs(Number(value) - 1) * 100);
}

/** The percentages each language names for a class. */
const named = (title: string) =>
	[
		...block(phrases, `SF2 Help ${title} Class Info Description`).matchAll(
			TEXT
		),
	].map(({ groups }) =>
		[...(groups?.text ?? "").matchAll(PERCENT)].map((m) =>
			Number(m.groups?.number)
		)
	);

const NUMBERED = /"\[\d\] /u;

describe("Slender Fortress class info", () => {
	test("the Scout's sprint is the one of class_stats.cfg", () => {
		const sprint = percent("scout", "sprint_multiplier");
		expect(named("Scout")).toEqual(Array.from({ length: 5 }, () => [sprint]));
	});

	test("the Engineer's flashlight is the one of class_stats.cfg", () => {
		const both = [
			percent("engineer", "flashlight_drain_rate"),
			percent("engineer", "flashlight_recharge_rate"),
		];
		const languages = named("Engineer");
		expect(languages).toHaveLength(5);
		for (const numbers of languages) {
			// Finnish leaves the recharge out.
			expect(numbers).toEqual(both.slice(0, numbers.length));
			expect(numbers.length).toBeGreaterThan(0);
		}
	});
});

/** The most a SourceMod menu sends to a player; what is longer loses its end, with the choices in it. */
const MENU_BYTES = 511;
/** "[SF2] ", the empty lines and the numbered choices around the texts of a menu, in the longest language. */
const AROUND = 45;
const LANGUAGE = /^\s*"(?<language>[a-z]+)"\s+"(?<text>.*)"$/gmu;
const DESCRIPTION =
	/^\t"(?<key>SF2 (?:Help [^"]*|[^"]* Menu) Description(?: 2)?)"$/gmu;
const ENDING = /(?: Menu)? Description.*/u;

describe("Slender Fortress menus", () => {
	test("no menu text is so long that its choices are cut off", () => {
		/** The bytes of a phrase in each language, as the menu sends it. */
		const bytes = (key: string) =>
			new Map(
				phrases.includes(`\t"${key}"\n`)
					? [...block(phrases, key).matchAll(LANGUAGE)].map(
							({ groups }) =>
								[
									groups?.language,
									Buffer.byteLength(
										(groups?.text ?? "")
											.replaceAll("\\n", "\n")
											.replaceAll("%%", "%")
									),
								] as const
						)
					: []
			);
		const keys = [...phrases.matchAll(DESCRIPTION)].map(
			(m) => m.groups?.key ?? ""
		);
		expect(keys.length).toBeGreaterThan(20);
		const long = keys.flatMap((key) => {
			const title = bytes(key.replace(ENDING, " Menu Title"));
			return [...bytes(key)]
				.filter(
					([language, size]) =>
						size + (title.get(language) ?? title.get("en") ?? 0) + AROUND >
						MENU_BYTES
				)
				.map(([language]) => `${key} (${language})`);
		});
		expect(long).toEqual([]);
	});
});

/** The most one chat line sends to a player (SayText2, `CSendMessage` of the plugin's morecolors.inc). */
const CHAT_BYTES = 252;
/** "[SF2] " and the color in front of a line. */
const BEFORE = 13;
/** The longest phrases the plugin puts in the chat. */
const CHAT = [
	"SF2 Ghost Mode Enabled",
	"SF2 Boxing Initiate",
	"SF2 Welcome Message",
	"SF2 Group Has Too Many Members",
	"SF2 Mute Mode Proxy",
	"SF2 Group Is Full",
];

describe("Slender Fortress chat", () => {
	test.each(CHAT)("%s fits in one chat line in every language", (key) => {
		const texts = [...block(phrases, key).matchAll(LANGUAGE)];
		expect(texts.length).toBeGreaterThan(0);
		const long = texts
			.filter(
				({ groups }) =>
					Buffer.byteLength(
						(groups?.text ?? "")
							.replaceAll("{default}", "1")
							.replaceAll(/\{[a-z]+\}/gu, "1234567")
					) +
						BEFORE >
					CHAT_BYTES
			)
			.map(({ groups }) => groups?.language);
		expect(long).toEqual([]);
	});
});

const OBJECTIVE = "SF2 Help Objective Description 2";
const STRAY_SPACE = /\\n [^\\]/u;

describe("Slender Fortress help", () => {
	test("the objective says that the round is played on RED", () => {
		const texts = [...block(phrases, OBJECTIVE).matchAll(LANGUAGE)].map(
			({ groups }) => ({ language: groups?.language, text: groups?.text ?? "" })
		);
		const english = texts.find(({ language }) => language === "en")?.text;
		expect(english?.replaceAll("\\n", " ")).toContain(
			"picked to play the round on RED"
		);
		for (const { text } of texts) {
			expect(text).not.toMatch(STRAY_SPACE);
		}
	});
});

describe("Slender Fortress class menu", () => {
	test("a class has no number of its own next to the number of its key", () => {
		expect(phrases).not.toMatch(NUMBERED);
	});
});
