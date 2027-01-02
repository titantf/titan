// server-admin: game mode titles of the in-game hop menu (`GET /servers/hop`).
// A server's modes are its browser tags (GameServer.tags, free text such as
// `MvM`, `machineattacks`, `Dodgeball`) without the tags that describe the box
// rather than the game (`new`, `highperformance`, `featured`); a server with no
// mode tag falls back to the game mode of its map prefix (`pl_` → Payload),
// then to "Other", so every server sits in at least one mode group.

/** Fallback group of a server with no mode tag and an unknown map prefix. */
export const OTHER_MODE = "Other";

/** Tags that are not a game mode (server-browser sections of the website). */
const NON_MODE_TAGS = new Set(["featured", "highperformance", "new"]);

/** Titles of the tags in use (lower-cased key). Unknown tags keep their own spelling. */
const TAG_TITLES: Readonly<Record<string, string>> = {
	afk: "Chill Zone",
	dodgeball: "Dodgeball",
	ff2: "Freak Fortress",
	freakfortress: "Freak Fortress",
	machineattacks: "Machine Attacks",
	mvm: "Mann vs. Machine",
	novus: "Novus MvM",
	sf2: "Slender Fortress",
	slender: "Slender Fortress",
	vsh: "VS Saxton Hale",
};

/** Stock and community map prefixes (`koth_harvest` → King of the Hill). */
const MAP_PREFIX_MODES: Readonly<Record<string, string>> = {
	arena: "Arena",
	cp: "Control Points",
	ctf: "Capture the Flag",
	ff2: "Freak Fortress",
	koth: "King of the Hill",
	mvm: "Mann vs. Machine",
	pass: "PASS Time",
	pd: "Player Destruction",
	pl: "Payload",
	plr: "Payload Race",
	rd: "Robot Destruction",
	sd: "Special Delivery",
	slender: "Slender Fortress",
	tc: "Territorial Control",
	tfdb: "Dodgeball",
	vsh: "VS Saxton Hale",
};

const UPPER_RE = /[A-Z]/;

/** Title of one tag: the known title, else the tag with its first letter upper-cased. */
export function tagTitle(tag: string): string {
	const trimmed = tag.trim();
	const known = TAG_TITLES[trimmed.toLowerCase()];
	if (known) {
		return known;
	}
	return UPPER_RE.test(trimmed)
		? trimmed
		: trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/** Game mode of a map from its prefix (`pl_upward` → Payload), null when unknown. */
export function mapMode(map: string): string | null {
	const at = map.indexOf("_");
	if (at <= 0) {
		return null;
	}
	return MAP_PREFIX_MODES[map.slice(0, at).toLowerCase()] ?? null;
}

/**
 * Mode titles of a server: its mode tags (deduplicated by title, in tag
 * order), else the map's game mode, else "Other". `map` is the raw map name
 * ("" while offline).
 */
export function serverModes(tags: readonly string[], map: string): string[] {
	const modes: string[] = [];
	for (const tag of tags) {
		const key = tag.trim().toLowerCase();
		if (!key || NON_MODE_TAGS.has(key)) {
			continue;
		}
		const title = tagTitle(tag);
		if (!modes.includes(title)) {
			modes.push(title);
		}
	}
	if (modes.length > 0) {
		return modes;
	}
	return [mapMode(map) ?? OTHER_MODE];
}
