// Cross-domain naming contract (ARCHITECTURE.md §6, §12): which domain owns
// which snapshot section, server section and counter prefix, and the hot paths
// handlers may patch without a rev bump. Renaming anything here is a breaking
// change for every plugin that reads it.
import type { Domain, SectionVisibility } from "./registry";

export interface ReservedSection {
	/** Dot-path patterns that may be patched via `ctx.hot` (`*` = one segment). */
	hotPaths: readonly string[];
	owner: Domain;
	visibility: SectionVisibility;
}

/** Player snapshot sections (§12). */
export const SNAPSHOT_SECTIONS = {
	/** The in-game casino gate: the `arcade` flag and the 18+ answer (casino). */
	arcade: { hotPaths: [], owner: "casino", visibility: "private" },
	battlepass: { hotPaths: [], owner: "quests-law", visibility: "public" },
	bans: { hotPaths: [], owner: "server-admin", visibility: "private" },
	bounty: {
		hotPaths: ["bounty.openCents"],
		owner: "casino",
		visibility: "private",
	},
	challenges: {
		hotPaths: ["challenges.items.*.progress"],
		owner: "challenges-contracts",
		visibility: "private",
	},
	/** Active personal cheat codes of the player (store). */
	cheats: { hotPaths: [], owner: "store", visibility: "private" },
	community: {
		hotPaths: ["community.contribution"],
		owner: "challenges-contracts",
		visibility: "public",
	},
	contracts: {
		hotPaths: ["contracts.active.score", "contracts.active.tasks.*.progress"],
		owner: "challenges-contracts",
		visibility: "private",
	},
	cosmetics: {
		hotPaths: [],
		owner: "presentation-gamemodes",
		visibility: "public",
	},
	dodgeball: {
		hotPaths: [],
		owner: "presentation-gamemodes",
		visibility: "public",
	},
	inventory: { hotPaths: [], owner: "items", visibility: "private" },
	loadout: { hotPaths: [], owner: "items", visibility: "public" },
	plus: { hotPaths: [], owner: "presentation-gamemodes", visibility: "public" },
	profile: {
		hotPaths: [
			"profile.score",
			"profile.level",
			"profile.levelProgress",
			"profile.rebirth.*",
		],
		owner: "foundation",
		visibility: "public",
	},
	quests: {
		hotPaths: ["quests.items.*.progress"],
		owner: "quests-law",
		visibility: "private",
	},
	roles: { hotPaths: [], owner: "server-admin", visibility: "private" },
	season: {
		hotPaths: [
			"season.xp",
			"season.level",
			"season.xpIntoLevel",
			"season.xpForNextLevel",
		],
		owner: "economy",
		visibility: "public",
	},
	settings: { hotPaths: [], owner: "foundation", visibility: "private" },
	social: {
		hotPaths: ["social.weeklyHours"],
		owner: "players-chat",
		visibility: "public",
	},
	stats: { hotPaths: ["stats.*"], owner: "economy", visibility: "public" },
	/** What the player tracks on the in-game side panel, in order (#748). */
	tracking: {
		hotPaths: [],
		owner: "challenges-contracts",
		visibility: "private",
	},
	wallet: { hotPaths: ["wallet.*"], owner: "economy", visibility: "private" },
} as const satisfies Record<string, ReservedSection>;

export type SectionName = keyof typeof SNAPSHOT_SECTIONS;
export const SECTION_NAMES = Object.keys(SNAPSHOT_SECTIONS) as SectionName[];

export const isSectionName = (value: string): value is SectionName =>
	Object.hasOwn(SNAPSHOT_SECTIONS, value);

/** Server (bootstrap) sections (§7.3, §12). */
export const SERVER_SECTIONS = {
	api: "foundation",
	/** Positions that take applications now, for the chat tips (#897). */
	applications: "server-admin",
	boosts: "economy",
	catalog: "store",
	/** The server's shared cheat code and its cooldown (store). */
	cheats: "store",
	commands: "server-admin",
	community: "challenges-contracts",
	content: "server-admin",
	dodgeball: "presentation-gamemodes",
	/** Event hosts on this server while their event runs (#836). */
	eventhosts: "server-admin",
	/** Salted hashes of banned IPs (official servers only). */
	ipbans: "server-admin",
	law: "quests-law",
	seasonal: "presentation-gamemodes",
	server: "server-admin",
	sponsor: "server-admin",
	time: "foundation",
	version: "server-admin",
	welcome: "server-admin",
} as const satisfies Record<string, Domain>;

export type ServerSectionName = keyof typeof SERVER_SECTIONS;

/** Hot-counter prefixes (§6). */
export const COUNTER_PREFIXES = {
	/** Whole amounts (damage, healing, credits) for career and season stats. */
	amount: "economy",
	challenge: "challenges-contracts",
	community: "challenges-contracts",
	contract: "challenges-contracts",
	/** Built-in weddings: couple score and seconds together (#764). */
	couple: "players-chat",
	/** Defeat the 7 Legends: damage on a legend's shared pool. */
	legend: "presentation-gamemodes",
	/** Foundation self-test counters (`sm_titanapi_selftest`); applied on `dev` servers only. */
	debug: "foundation",
	mission: "quests-law",
	playtime: "players-chat",
	quest: "quests-law",
	stat: "economy",
	xp: "economy",
} as const satisfies Record<string, Domain>;

export type CounterPrefix = keyof typeof COUNTER_PREFIXES;
