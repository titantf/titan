// Formatting for the map page. Pure, no clock, no zod (client islands use it).
import { countLabel, formatNumber, percentShares } from "@/lib/format";

/**
 * A round or record length: 42 -> "42s", 522 -> "8m 42s", 480 -> "8m",
 * 3725 -> "1h 2m". Rounded to whole seconds; bad input is "0s".
 */
export function formatDuration(seconds: number): string {
	const total = seconds > 0 ? Math.round(seconds) : 0;
	const h = Math.floor(total / 3600);
	const m = Math.floor((total % 3600) / 60);
	const s = total % 60;
	if (h > 0) {
		return m > 0 ? `${h}h ${m}m` : `${h}h`;
	}
	if (m > 0) {
		return s > 0 ? `${m}m ${s}s` : `${m}m`;
	}
	return `${s}s`;
}

/** One decimal, never rounded down to 0: 0.04 -> "under 0.1", 1.24 -> "1.2". */
export function tenths(value: number): string {
	return value > 0 && value < 0.1
		? "under 0.1"
		: formatNumber(Math.round(value * 10) / 10);
}

/** Mean players: "18.5 players", never rounded down to 0 (#3177). */
export function meanPlayers(players: number): string {
	if (players > 0 && players < 0.1) {
		return `${tenths(players)} players`;
	}
	return countLabel(Math.round(players * 10) / 10, "player");
}

/** Kills per death with two decimals; no deaths counts as one death. */
export function kdRatio(kills: number, deaths: number): string {
	return (Math.max(0, kills) / Math.max(1, deaths)).toFixed(2);
}

/** Whole-number share of wins that adds up to 100; all zero without rounds. */
export function winShares(wins: {
	blu: number;
	red: number;
	stalemate: number;
}) {
	const [red = 0, stalemate = 0, blu = 0] = percentShares([
		wins.red,
		wins.stalemate,
		wins.blu,
	]);
	return {
		blu,
		red,
		stalemate,
		total: wins.red + wins.stalemate + wins.blu,
	};
}

/** Wins as a share of rounds: "54%", "None" without rounds. */
export function winRate(wins: number, rounds: number): string {
	if (rounds <= 0) {
		return "None";
	}
	return `${Math.round((Math.min(wins, rounds) / rounds) * 100)}%`;
}

const LETTER_DIGIT = /([a-z])(\d)/gi;
const WORD_BREAK = /[\s_\-.]+/;
const DIGITS = /^\d+$/;
// Camera entity class names a mapper left in the name (info_observer_point,
// point_devshot_camera). "Point" alone is a real word in TF2 ("Last Point"),
// so it only goes as part of these.
const CAMERA_CLASSES =
	/info[\s_\-.]*observer[\s_\-.]*point|point[\s_\-.]*devshot[\s_\-.]*camera/gi;
const FIRST_LETTER = /^./;

const CAMERA_NOISE = new Set([
	"cam",
	"camera",
	"devshot",
	"info",
	"observer",
	"spec",
	"spectator",
]);

/**
 * A caption from a mapper's camera `targetname`: "spec_cam_mid" -> "Mid",
 * "observer_blu_spawn2" -> "Blu Spawn 2", "devshot_01" -> null (numbers only).
 */
export function cameraCaption(name: string | null | undefined): string | null {
	if (!name) {
		return null;
	}
	const words = name
		.replace(CAMERA_CLASSES, " ")
		.replace(LETTER_DIGIT, "$1 $2")
		.split(WORD_BREAK)
		.map((w) => w.toLowerCase())
		.filter((w) => w && !CAMERA_NOISE.has(w));
	if (words.length === 0 || words.every((w) => DIGITS.test(w))) {
		return null;
	}
	return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** Shots whose `camera` is a credit line, not a camera targetname. */
const CREDIT_KINDS = new Set(["upload", "scraped"]);

/**
 * The credit of an uploaded or imported picture, as written: the caption
 * staff typed ("Screenshot: Fillmore via GameBanana") or the map stills line
 * ("Steam Workshop: <item>", "In-game capture by titan.tf"). Null for the
 * rig's shots, whose `camera` is a targetname (see cameraCaption).
 */
export function uploadCredit(
	shot: { camera: string | null; kind: string } | null | undefined
): string | null {
	if (!(shot && CREDIT_KINDS.has(shot.kind))) {
		return null;
	}
	return shot.camera?.trim() || null;
}

const RECORD_TITLES: Record<string, { time: boolean; title: string }> = {
	"fastest-round": { time: true, title: "Fastest round" },
	"longest-round": { time: true, title: "Longest round" },
	"most-kills-life": { time: false, title: "Most kills in one life" },
};

const BOTH = new Set(["fastest-round", "longest-round"]);

/**
 * A map with one long enough round has it as its fastest and as its longest:
 * one record then, not the same time twice.
 */
export function shownRecords<
	T extends { at: string; kind: string; value: number },
>(records: readonly T[]): (T & { title?: string })[] {
	const [first, second] = records.filter((r) => BOTH.has(r.kind));
	if (!(first && second) || first.at !== second.at) {
		return [...records];
	}
	return records.flatMap((r) => {
		if (r === second) {
			return [];
		}
		return [r === first ? { ...r, title: "Fastest and longest round" } : r];
	});
}

/** Title and value text of a record; unknown kinds get a readable title. */
export function recordText(kind: string, value: number) {
	const known = RECORD_TITLES[kind];
	const title =
		known?.title ??
		kind
			.split("-")
			.filter(Boolean)
			.join(" ")
			.replace(FIRST_LETTER, (c) => c.toUpperCase());
	const time = known?.time ?? kind.endsWith("-round");
	return {
		title,
		value: time ? formatDuration(value) : formatNumber(value),
	};
}
