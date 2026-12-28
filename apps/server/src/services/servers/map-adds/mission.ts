// What a mission file that comes with a map says about itself
// (titantf/titan#1489): its shown name and difficulty from the file name, its
// waves from the text. The same rules as the in-game menu
// (titan-mvm/catalog.sp) and scripts/game/gen-missions.ts, which the API
// server cannot import; ./mission.test.ts holds them against its list.
import { importPop } from "@hype/contracts/mvm/pop-import";
import {
	MISSION_TIER_LABELS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import {
	MISSION_LABEL_MAX,
	type NewServerMission,
} from "@hype/contracts/staff-mission-pools";

const LEADING_DIGITS = /^\d+/u;
const TRAILING_DIGITS = /\d+$/u;
const LEADING_UNDERSCORES = /^_+/u;
const NEWLINE = /\r?\n/u;
/** A quoted string, a brace or a bare word. */
const TOKEN = /"[^"]*"?|[{}]|[^\s{}"]+/gu;
/** The Mission Maker and most authors say so at the top. */
const RAFMOD = /rafmod/iu;

const TIER_WORDS = new Map<string, MissionTier>([
	["adv", "advanced"],
	["advanced", "advanced"],
	["easy", "normal"],
	["exp", "expert"],
	["expert", "expert"],
	["int", "intermediate"],
	["intermediate", "intermediate"],
	["nor", "normal"],
	["norm", "normal"],
	["normal", "normal"],
]);

function tierOf(word: string): MissionTier {
	const text = word
		.replace(LEADING_DIGITS, "")
		.replace(TRAILING_DIGITS, "")
		.toLowerCase();
	if (text === "") {
		return word === "666" ? "666" : "other";
	}
	return TIER_WORDS.get(text) ?? "other";
}

function wordLabel(word: string, tier: MissionTier | null): string {
	const number = TRAILING_DIGITS.exec(word)?.[0] ?? "";
	const letters = number ? word.slice(0, -number.length) : word;
	if (!letters) {
		return number;
	}
	// "v60" and "xlr-8" stay one word (titantf/titan#2259).
	if (letters.endsWith("-") || letters.toLowerCase() === "v") {
		return word.charAt(0).toUpperCase() + word.slice(1);
	}
	const text = tier
		? MISSION_TIER_LABELS[tier]
		: letters.charAt(0).toUpperCase() + letters.slice(1);
	return number ? `${text} ${number}` : text;
}

/** Shown name and difficulty of the mission file `name` (without `.pop`). */
export function describeMission(
	map: string,
	name: string
): { label: string; tier: MissionTier } {
	const rest = name.slice(map.length).replace(LEADING_UNDERSCORES, "");
	if (!rest) {
		return { label: "Default mission", tier: "other" };
	}
	const words = rest.split("_");
	// "666" is a difficulty only in front: adv_666_hell_overdrive is Advanced.
	const at = words.findIndex((word, n) => {
		const tier = tierOf(word);
		return tier !== "other" && (tier !== "666" || n === 0);
	});
	const tier = at === -1 ? "other" : tierOf(words[at] ?? "");
	const label = words
		.map((word, n) => wordLabel(word, n === at ? tier : null))
		.filter((word, n) => word && !(n === 0 && at === 0 && words.length > 1))
		.join(" ");
	return { label, tier };
}

/** The "Wave" blocks right below the root block. */
export function countWaves(popfile: string): number {
	let depth = 0;
	let waves = 0;
	let word = "";
	for (const line of popfile.split(NEWLINE)) {
		for (const [token] of withoutComment(line).matchAll(TOKEN)) {
			if (token === "{") {
				waves += depth === 1 && word.toLowerCase() === "wave" ? 1 : 0;
				depth += 1;
				word = "";
			} else if (token === "}") {
				depth -= 1;
				word = "";
			} else {
				word = token.replaceAll('"', "");
			}
		}
	}
	return waves;
}

/** A line up to `//`, which inside quotes is text. */
function withoutComment(line: string): string {
	let quoted = false;
	for (let i = 0; i < line.length; i += 1) {
		if (line[i] === '"') {
			quoted = !quoted;
		} else if (!quoted && line.startsWith("//", i)) {
			return line.slice(0, i);
		}
	}
	return line;
}

/** By its text, or by keys that the stock game does not read. */
function needsRafmod(map: string, popfile: string): boolean {
	if (RAFMOD.test(popfile)) {
		return true;
	}
	const read = importPop(popfile, { map });
	return read.ok && read.mission.needsRafmod;
}

/** The mission as the mission pools take it. */
export function missionOf(
	map: string,
	name: string,
	popfile: string
): NewServerMission {
	const { label, tier } = describeMission(map, name);
	return {
		label: label.slice(0, MISSION_LABEL_MAX).trim() || name,
		makerId: null,
		map,
		name,
		needsRafmod: needsRafmod(map, popfile),
		popfile,
		source: "upload",
		submissionId: null,
		tier,
		waves: countWaves(popfile),
	};
}
