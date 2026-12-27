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
