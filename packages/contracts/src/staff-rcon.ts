// The admin console box (Servers > RCON and a machine's Console tab,
// titantf/titan#1477): what it suggests, which commands ask before they run,
// and which hold a secret. A secret is never suggested, never kept in the
// recent list and never shown: `redactRcon` hides the value.

export type RconSource = "sourcemod" | "tf2" | "titan";

export const RCON_SOURCE_LABELS: Record<RconSource, string> = {
	sourcemod: "SourceMod",
	tf2: "TF2",
	titan: "Titan",
};

/** One command or setting the console box can complete. */
export interface RconEntry {
	/** Its arguments as shown: `<player> [reason]`; "" for none. */
	args: string;
	/** A setting's value when nobody changed it; null for a command. */
	defaultValue: string | null;
	description: string;
	/** The chosen server last reported without the plugin that has it. */
	missing: boolean;
	name: string;
	source: RconSource;
	/** Values worth offering for a setting. */
	values: string[];
}

/** What can be typed on one server; changes with its plugins. */
export interface RconCatalog {
	entries: RconEntry[];
	maps: string[];
}

/** One player on the chosen server. */
export interface RconPlayer {
	name: string;
	/** `[U:1:123]`, "" when the server has not said who it is. */
	steam3: string;
}

/** What moves while staff type: who is on, and what they ran before. */
export interface RconContext {
	players: RconPlayer[];
	recent: string[];
}

/* --------------------------------- secrets -------------------------------- */

const SECRET_WORDS =
	"passw|token|secret|webhook|api_?key|auth_?key|_key\\b|steamaccount";
const SECRET_RE = new RegExp(SECRET_WORDS, "i");
/** A name with a secret word in it, and what follows it. */
const SECRET_NAME_RE = new RegExp(
	`^(?<head>.*?[\\w.]*(?:${SECRET_WORDS})\\w*["']?)(?<rest>.*)$`,
	"i"
);
/** `"rcon_password" = "x"`, `rcon_password : x`: how a console shows one. */
const SECRET_OUTPUT_RE = new RegExp(
	`(?<head>["']?[\\w.]*(?:${SECRET_WORDS})\\w*["']?\\s*(?:=|:|\\bis\\b)\\s*)(?:"[^"\\n]*"|[^\\s"]+)`,
	"gi"
);
/** Commands that only talk: their words are never a secret's value. */
const SAY_RE =
	/^(?:say|say_team|sm_(?:say|csay|hsay|dsay|tsay|chat|msay|psay))$/i;
const SPACE_RE = /\s+/;
const SEGMENT_RE = /(?:"[^"]*"?|[^";])+/g;

export const RCON_HIDDEN = "••••";

/** Whether a command or setting name is one that holds a secret. */
export const isSecretRconName = (name: string): boolean => SECRET_RE.test(name);

/** The commands of one console line, which `;` separates (not in quotes). */
const segmentsOf = (line: string): string[] =>
	(line.match(SEGMENT_RE) ?? []).map((part) => part.trim()).filter(Boolean);

const firstWord = (segment: string) =>
	(segment.split(SPACE_RE)[0] ?? "").replaceAll('"', "").toLowerCase();

function redactSegment(segment: string): string {
	if (SAY_RE.test(firstWord(segment))) {
		return segment;
	}
	const found = SECRET_NAME_RE.exec(segment)?.groups;
	return found?.rest?.trim() ? `${found.head} ${RCON_HIDDEN}` : segment;
}

/** Whether a console line reads or sets a secret. */
export const isSecretRcon = (line: string): boolean =>
	segmentsOf(line).some(
		(segment) => !SAY_RE.test(firstWord(segment)) && SECRET_RE.test(segment)
	);

/** The line with the value of a secret hidden; any other line as it is. */
export const redactRcon = (line: string): string =>
	isSecretRcon(line) ? segmentsOf(line).map(redactSegment).join("; ") : line;

/** What the server answered, with the values of secrets hidden. */
export const redactRconOutput = (output: string): string =>
	output.replace(SECRET_OUTPUT_RE, `$<head>${RCON_HIDDEN}`);

/* ----------------------------- ask before it runs -------------------------- */

const STOP_RE =
	/^(?:quit|exit|_restart|restart|shutdown|killserver|sv_shutdown)$/;
const MAP_RE = /^(?:map|changelevel|changelevel2|sm_map|sm_restartmap)$/;
const ROUND_RE =
	/^(?:mp_restartgame|mp_restartgame_immediate|mp_restartround|mp_scrambleteams|mp_waitingforplayers_restart|tf_mvm_popfile|tf_mvm_jump_to_wave)$/;
const UNLOAD_RE =
	/^(?:sm\s+plugins\s+(?:unload|unload_all|reload|refresh)|sm\s+exts\s+(?:unload|reload)|meta\s+(?:unload|clear|force_unload))\b/i;
/** Commands that only pass on the command after them. */
const WRAPPER_RE = /^(?:sm_rcon|sm_sc|rcon)\s+/i;
const PUNISH_RE =
	/^sm_(?:ban|beacon|blind|burn|drug|firebomb|freeze|freezebomb|gag|kick|move|mute|rename|resize|respawn|setclass|silence|slap|slay|smite|timebomb|warn)$/;
const GROUP_RE = /(?:^|\s)"?@(?!me\b|aim\b)!?\w+/i;

const WARNINGS = {
	everyone: "This hits a whole group of players at once.",
	kickall: "This disconnects everyone on the server.",
	locked: "Players without the password can't join any more.",
	map: "This ends the round and loads a map for everyone.",
	plugins: "This stops or restarts plugins while people play.",
	round: "This throws away the round everyone is playing.",
	stop: "This stops the server and disconnects everyone on it.",
};

function segmentWarning(raw: string): string | null {
	let segment = raw;
	while (WRAPPER_RE.test(segment)) {
		segment = segment.replace(WRAPPER_RE, "").replaceAll('"', "");
	}
	const name = firstWord(segment);
	const hasArgs = SPACE_RE.test(segment);
	if (STOP_RE.test(name)) {
		return WARNINGS.stop;
	}
	if (name === "kickall") {
		return WARNINGS.kickall;
	}
	// Without an argument these only print something.
	if (name === "sm_restartmap" || (hasArgs && MAP_RE.test(name))) {
		return WARNINGS.map;
	}
	if (hasArgs && ROUND_RE.test(name)) {
		return WARNINGS.round;
	}
	if (UNLOAD_RE.test(segment)) {
		return WARNINGS.plugins;
	}
	if (hasArgs && name === "sv_password") {
		return WARNINGS.locked;
	}
	return PUNISH_RE.test(name) && GROUP_RE.test(segment)
		? WARNINGS.everyone
		: null;
}

/**
 * Why a console line asks before it runs, in words; null when it just runs.
 * Every command of the line counts: `say hi; quit` stops the server too.
 */
export function rconWarning(line: string): string | null {
	for (const segment of segmentsOf(line)) {
		const warning = segmentWarning(segment);
		if (warning) {
			return warning;
		}
	}
	return null;
}

/** Commands that are marked in the list whatever their arguments are. */
export const isDisruptiveRcon = (name: string): boolean =>
	rconWarning(`${name} 1`) !== null;
