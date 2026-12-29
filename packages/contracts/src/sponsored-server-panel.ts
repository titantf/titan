/**
 * The panel of a sponsored server (`/api/servers/sponsored*`, titantf/titan#672):
 * its owner and co-admins start and stop it, pick its template and change a
 * short list of game settings; the owner picks the co-admins. Root opens every
 * panel as `root` (titantf/titan#5077) and does what the owner can.
 *
 * Response types plus the rules both sides must agree on. No zod here: the web
 * panel imports this file. A person who is not on the server gets 404.
 */
import type { HostStats, PowerState } from "./staff-server-hosts";
import type { StaffServerPlace } from "./staff-server-place";
import type { SponsorTemplate } from "./staff-server-templates";

/** The owner's own page; staff make it one (staff-sponsored-servers.ts). */
export const SPONSORED_ROLES = ["owner", "co-admin", "root"] as const;
export type SponsoredRole = (typeof SPONSORED_ROLES)[number];

/** Power actions of the panel: a force stop stays with staff. */
export const SPONSORED_POWER_ACTIONS = ["start", "restart", "stop"] as const;
export type SponsoredPowerAction = (typeof SPONSORED_POWER_ACTIONS)[number];

/* -------------------------------- settings -------------------------------- */

interface SettingBase {
	hint: string;
	label: string;
	/** The server setting (cvar) it changes. */
	name: string;
}
export interface SwitchSetting extends SettingBase {
	kind: "switch";
}
export interface NumberSetting extends SettingBase {
	kind: "number";
	max: number;
	min: number;
	unit: string;
}
export type SponsoredSetting = NumberSetting | SwitchSetting;

/**
 * The only settings a sponsor can change: rules of the match that cannot run a
 * command, reach a file or a player's address, or touch Valve's cheat checks.
 */
export const SPONSORED_SETTINGS: readonly SponsoredSetting[] = [
	{
		hint: "How long a map runs before the next one.",
		kind: "number",
		label: "Time per map",
		max: 180,
		min: 5,
		name: "mp_timelimit",
		unit: "minutes",
	},
	{
		hint: "The map ends after this many rounds. 0 is no limit.",
		kind: "number",
		label: "Rounds per map",
		max: 50,
		min: 0,
		name: "mp_maxrounds",
		unit: "rounds",
	},
	{
		hint: "The map ends when a team has won this many rounds. 0 is no limit.",
		kind: "number",
		label: "Wins per map",
		max: 50,
		min: 0,
		name: "mp_winlimit",
		unit: "wins",
	},
	{
		hint: "Moves players when one team has too many.",
		kind: "switch",
		label: "Balance the teams",
		name: "mp_autoteambalance",
	},
	{
		hint: "How many more players one team may have. 0 is no limit.",
		kind: "number",
		label: "Team size difference",
		max: 30,
		min: 0,
		name: "mp_teams_unbalance_limit",
		unit: "players",
	},
	{
		hint: "Both teams hear each other's voice chat.",
		kind: "switch",
		label: "Voice chat for everyone",
		name: "sv_alltalk",
	},
	{
		hint: "Weapons can do critical hits by chance.",
		kind: "switch",
		label: "Random critical hits",
		name: "tf_weapon_criticals",
	},
	{
		hint: "Shotgun pellets always fly in the same pattern.",
		kind: "switch",
		label: "Fixed shotgun pattern",
		name: "tf_use_fixed_weaponspreads",
	},
	{
		hint: "Every hit from the same distance does the same damage.",
		kind: "switch",
		label: "Same damage every time",
		name: "tf_damage_disablespread",
	},
	{
		hint: "Players come back right after they die.",
		kind: "switch",
		label: "Instant respawn",
		name: "mp_disable_respawn_times",
	},
];

const BY_NAME = new Map(SPONSORED_SETTINGS.map((s) => [s.name, s]));
const WHOLE_NUMBER_RE = /^\d{1,4}$/;

export const sponsoredSetting = (name: string): SponsoredSetting | null =>
	BY_NAME.get(name.toLowerCase()) ?? null;

/** Why a value is refused, in words for the owner; null when it is fine. */
export function sponsoredSettingProblem(
	name: string,
	value: string
): string | null {
	const setting = sponsoredSetting(name);
	if (!setting) {
		return `${name} cannot be changed here`;
	}
	if (setting.kind === "switch") {
		return value === "0" || value === "1"
			? null
			: `${setting.label} is on or off`;
	}
	const ok =
		WHOLE_NUMBER_RE.test(value) &&
		Number(value) >= setting.min &&
		Number(value) <= setting.max;
	return ok
		? null
		: `${setting.label} is a whole number from ${setting.min} to ${setting.max}`;
}

export interface SponsoredSettingValue {
	name: string;
	/** What the owner or staff set for this server; null: not set. */
	own: string | null;
	/** What the template gives without it; null: the game's own value. */
	standard: string | null;
}

/* -------------------------------- responses ------------------------------- */

export interface SponsoredPerson {
	avatar: string;
	/** "" when the player set none. */
	name: string;
	steamId: string;
}

export interface SponsoredLive {
	map: string;
	players: number;
	slots: number;
}

/** One row of GET /api/servers/sponsored/mine. */
export interface MySponsoredServer extends StaffServerPlace {
	id: string;
	/** Null while the server is offline. */
	live: SponsoredLive | null;
	role: SponsoredRole;
	templateName: string | null;
}

export interface MySponsoredServers {
	items: MySponsoredServer[];
}

/** A change the owner, a co-admin or root made. */
export interface SponsoredChange {
	at: string;
	by: string;
	id: string;
	text: string;
}

/** GET /api/servers/sponsored/:id. */
export interface SponsoredServerPanel extends StaffServerPlace {
	/** The newest changes first. */
	changes: SponsoredChange[];
	coAdmins: SponsoredPerson[];
	id: string;
	owner: SponsoredPerson;
	/** Last paid moment; null: no end date. */
	paidUntil: string | null;
	role: SponsoredRole;
	settings: SponsoredSettingValue[];
	/** Goes up by one with every save of this server's settings. */
	settingsRevision: number;
	template: { id: string; name: string } | null;
	/** The templates staff opened to sponsors, A to Z. */
	templates: SponsorTemplate[];
}

/**
 * GET /api/servers/sponsored/:id/machine. `none`: titan does not manage the
 * machine from the site yet; `unreachable`: it gave no answer just now.
 */
export const SPONSORED_CONNECTIONS = ["ready", "none", "unreachable"] as const;
export interface SponsoredMachine {
	/** Start, restart and stop are switched on for this server. */
	canPower: boolean;
	connection: (typeof SPONSORED_CONNECTIONS)[number];
	playersOnline: number | null;
	state: PowerState | null;
	stats: HostStats | null;
}
