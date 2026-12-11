// Formatting for the map page. Pure, no clock, no zod (client islands use it).
import { formatNumber, percentShares } from "@/lib/format";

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

const LETTER_DIGIT = /(?<letter>[a-z])(?<digit>\d)/giu;
const WORD_BREAK = /[\s_\-.]+/u;
const DIGITS = /^\d+$/u;
// Camera entity class names a mapper left in the name (info_observer_point,
// point_devshot_camera). "Point" alone is a real word in TF2 ("Last Point"),
// so it only goes as part of these.
const CAMERA_CLASSES =
	/info[\s_\-.]*observer[\s_\-.]*point|point[\s_\-.]*devshot[\s_\-.]*camera/giu;
const FIRST_LETTER = /^./u;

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

const RECORD_TITLES: Record<string, { time: boolean; title: string }> = {
	"fastest-round": { time: true, title: "Fastest round" },
	"longest-round": { time: true, title: "Longest round" },
	"most-kills-life": { time: false, title: "Most kills in one life" },
};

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
