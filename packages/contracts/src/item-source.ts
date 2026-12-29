// What a player did to get an item, in one wording for the whole site (#1963):
// the new items window, its notification, the item's details, the Drops page
// and the game's own line all read it from here. The server stores an
// `ItemSource` when it hands an item out; nothing guesses one later.
// Zod-free: client components import the wording (schema: ./item-source-schema).
import { placedServerName } from "./server-name";

/** Everything a player can do that hands them an item. */
export const ITEM_SOURCE_KINDS = [
	"adopted-pet",
	"advent",
	"agent-tag",
	"armageddon",
	"art",
	"basket-of-eggs",
	"battlepass",
	"birthday",
	"blueprint",
	"boss",
	"boss-head",
	"bounty",
	"card-set",
	"challenge",
	"challenge-set",
	"chemistry",
	"community-challenge",
	"community-overtime",
	"community-rank",
	"contest",
	"contract",
	"daily-games",
	"daily-streak",
	"farm",
	"fragment",
	"gift_wrap",
	"giftapult",
	"hunt",
	"kept-weapon",
	"legend",
	"level-up",
	"loot",
	"lunar-new-year",
	"medal",
	"mission",
	"pet-breeding",
	"pet-expedition",
	"pet-present",
	"pet-stray",
	"player-contract",
	"playtime",
	"quest",
	"rebirth",
	"reward-chest",
	"robot-head",
	"season",
	"slender-head",
	"stack-of-chests",
	"starter-blueprint",
	"team-contract",
	"titan-plus",
	"title",
	"tournament",
	"weekly-playtime",
	"workshop",
] as const;
export type ItemSourceKind = (typeof ITEM_SOURCE_KINDS)[number];

/** How one item was earned. Only what is known is set. */
export interface ItemSource {
	/** The contract, campaign, contest… for its link. */
	id?: string;
	kind: ItemSourceKind;
	/** The contract's, challenge's or season's name. */
	name?: string;
	/** The levels, the day, the hours, the week (then the place)… */
	numbers?: number[];
	/** The game server it was found on. */
	server?: string;
}

/**
 * What a cause may say the player was doing: a kind, one of the families that
 * carry their size or origin, or `game` for a reason nobody named.
 */
export type ItemActivity =
	| ItemSourceKind
	| "game"
	| `kept-weapon-${string}`
	| `robot-head-${string}`;

interface SourceText {
	/** The heading over its items; the line itself when absent. */
	group?: (source: ItemSource) => string;
	/** The page that shows it, when it has one. */
	href?: (source: ItemSource) => string | null;
	/** What the player did. Reads alone and after a name ("Dana reached level 42"). */
	line: (source: ItemSource) => string;
	/** It happens anywhere in play, so the server's name says more. */
	where?: true;
}

const always = (text: string) => () => text;

/** "Finished the contract Rocket Man", or "Finished a contract". */
const named = (known: string, unknown: string) => (source: ItemSource) =>
	source.name ? `${known} ${source.name}` : unknown;

const heading =
	(label: string, unknown: string) =>
	({ name }: ItemSource) =>
		name ? `${label}: ${name}` : unknown;

const byId = (path: string, fallback: string | null) => (source: ItemSource) =>
	source.id ? `${path}${encodeURIComponent(source.id)}` : fallback;

/** Levels listed one by one; more than this read as a range. */
const LEVELS_NAMED = 4;

/** "level 42", "levels 40, 42 and 44", "levels 3 to 57". */
function levelsText(numbers: readonly number[] = []): string | null {
	const levels = [...new Set(numbers)].sort((a, b) => a - b);
	const last = levels.at(-1);
	if (last === undefined) {
		return null;
	}
	if (levels.length === 1) {
		return `level ${last}`;
	}
	return levels.length > LEVELS_NAMED
		? `levels ${levels[0]} to ${last}`
		: `levels ${levels.slice(0, -1).join(", ")} and ${last}`;
}

const capital = (text: string) =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const CAMPAIGN_PATH = "/contracts/campaign?set=";

/** The one wording of every kind. A kind without a line does not compile. */
const SOURCE_TEXT: Readonly<Record<ItemSourceKind, SourceText>> = {
	"adopted-pet": { line: always("Adopted before pets were items") },
	advent: {
		href: always("/advent"),
		line: ({ numbers }) =>
			numbers?.[0]
				? `Opened door ${numbers[0]} of the Advent calendar`
				: "Opened a door of the Advent calendar",
	},
	"agent-tag": {
		href: byId("/events/", "/events"),
		line: ({ name }) =>
			`Joined ${name ?? "an event"} as one of the first 100 players`,
	},
	armageddon: { line: always("Played during Armageddon"), where: true },
	art: {
		href: always("/collection/art"),
		line: always("Finished an artwork from nine art pieces"),
	},
	"basket-of-eggs": {
		line: always("Found in a Basket of Eggs"),
		where: true,
	},
	battlepass: {
		group: ({ name, numbers }) =>
			[name ?? "Battle pass", levelsText(numbers)].filter(Boolean).join(", "),
		href: byId("/battlepass/", null),
		line: ({ name, numbers }) =>
			`Reached ${levelsText(numbers) ?? "a level"} of ${name ?? "the battle pass"}`,
	},
	birthday: { line: always("Got a birthday gift from Titan") },
	blueprint: {
		href: always("/blueprints"),
		line: always("Crafted from a blueprint"),
	},
	boss: { line: always("Fought a boss"), where: true },
	"boss-head": {
		line: always("Took the head of a Freak Fortress boss"),
		where: true,
	},
	bounty: {
		href: always("/leaderboards/bounties"),
		line: always("Collected a bounty"),
	},
	"card-set": {
		href: always("/inventory/cards"),
		line: always("Crafted from a card set"),
	},
	challenge: {
		group: heading("Challenge", "Challenges"),
		href: byId(CAMPAIGN_PATH, "/contracts/campaign"),
		line: named("Finished the challenge", "Finished a challenge"),
	},
	"challenge-set": {
		group: heading("Campaign", "Campaigns"),
		href: byId(CAMPAIGN_PATH, "/contracts/campaign"),
		line: named("Finished every challenge of", "Finished a campaign"),
	},
	chemistry: {
		href: always("/chemistry"),
		line: always("Made with chemistry"),
	},
	"community-challenge": {
		href: always("/contracts/community"),
		line: ({ numbers }) =>
			numbers?.[0]
				? `Reached the community goal of week ${numbers[0]}`
				: "Reached a community goal",
	},
	"community-overtime": {
		group: ({ numbers }) =>
			numbers?.[1]
				? `Community contract, Overtime stage ${numbers[1]}`
				: "Community contract, Overtime",
		href: always("/contracts/community"),
		line: ({ numbers }) =>
			numbers?.[1]
				? `Reached Overtime stage ${numbers[1]} of the community contract of week ${numbers[0]}`
				: "Helped in Overtime of a community contract",
	},
	"community-rank": {
		href: always("/contracts/community"),
		line: ({ numbers }) =>
			numbers?.[1]
				? `Took place ${numbers[1]} in the community challenge of week ${numbers[0]}`
				: "Took a place in the community challenge",
	},
	contest: {
		href: byId("/contests/", "/contests"),
		line: always("Won an art contest"),
	},
	contract: {
		group: heading("Contract", "Contracts"),
		href: ({ name }) =>
			name ? `/contracts?q=${encodeURIComponent(name)}` : "/contracts",
		line: named("Finished the contract", "Finished a contract"),
	},
	"daily-games": {
		href: always("/arcade/daily"),
		line: always("Won in Daily Games"),
	},
	"daily-streak": {
		line: ({ numbers }) =>
			numbers?.[0]
				? `Kept a posting streak of ${numbers[0]} days`
				: "Kept a posting streak",
	},
	farm: { href: always("/arcade/farm"), line: always("Found on the farm") },
	fragment: { line: always("Found in a supply fragment") },
	gift_wrap: { line: always("Found in a wrapped present") },
	giftapult: { line: always("Caught from a Giftapult"), where: true },
	hunt: { href: always("/hunt"), line: always("From The Hunt"), where: true },
	"kept-weapon": { line: always("Kept a weapon from play"), where: true },
	legend: {
		href: always("/return-of-the-legends"),
		line: named("Fought the legend", "Fought in Return of the Legends"),
	},
	"level-up": {
		group: ({ numbers }) => capital(levelsText(numbers) ?? "level up"),
		line: ({ numbers }) => `Reached ${levelsText(numbers) ?? "a new level"}`,
	},
	loot: { line: always("Found while playing"), where: true },
	"lunar-new-year": { line: always("Opened a Lunar New Year red packet") },
	medal: {
		href: always("/inventory/medals"),
		line: always("Earned a medal"),
	},
	mission: {
		group: heading("Mission", "Missions"),
		line: named("Finished the mission", "Finished a mission"),
	},
	"pet-breeding": { line: always("Hatched from an egg of two pets") },
	"pet-expedition": {
		href: always("/pets/expeditions"),
		line: always("Brought back from a pet expedition"),
	},
	"pet-present": { line: always("Got a present from a pet"), where: true },
	"pet-stray": { line: always("Won over a stray pet"), where: true },
	"player-contract": {
		group: heading("Contract", "Contracts"),
		href: byId("/workshop/contracts/", "/workshop/contracts"),
		line: named("Finished the contract", "Finished a player's contract"),
	},
	playtime: { line: always("Found while playing"), where: true },
	quest: {
		href: always("/contracts"),
		line: named("Finished the daily contract", "Finished a daily contract"),
	},
	rebirth: {
		href: always("/rebirth"),
		line: ({ numbers }) =>
			numbers?.[0] ? `Reached rebirth ${numbers[0]}` : "Started a rebirth",
	},
	"reward-chest": { line: always("Got a reward chest") },
	"robot-head": { line: always("Kept the head of a robot"), where: true },
	season: {
		// Only a place is on the leaderboard: a season's item was paid by play.
		href: ({ numbers }) => (numbers?.[0] ? "/leaderboards/seasons" : null),
		line: ({ name, numbers }) => {
			const season = name ?? "a season";
			return numbers?.[0]
				? `Took place ${numbers[0]} in ${season}`
				: `Earned in ${season}`;
		},
	},
	"slender-head": {
		line: always("Got the head of a Slender Fortress boss"),
		where: true,
	},
	"stack-of-chests": {
		line: always("Found in a Stack of Chests"),
		where: true,
	},
	"starter-blueprint": {
		href: always("/blueprints"),
		line: always("Got a first blueprint to craft with"),
	},
	"team-contract": {
		group: heading("Team contract", "Team contracts"),
		href: always("/contracts/team"),
		line: named("Finished the team contract", "Finished a team contract"),
	},
	"titan-plus": {
		href: always("/plus"),
		line: always("Got as a Titan+ member"),
	},
	title: { href: always("/titles"), line: always("Earned a title") },
	tournament: {
		href: always("/tournament"),
		line: named("Took a place in", "Took a place in a tournament"),
	},
	"weekly-playtime": {
		line: ({ numbers }) =>
			numbers?.[0]
				? `Got the weekly play time reward for ${numbers[0]} hours`
				: "Got the weekly play time reward",
	},
	workshop: {
		href: always("/workshop"),
		line: always("Made it for the Workshop"),
	},
};

/** "Reached level 42", "Found while playing on Dodgeball 1". */
export function sourceLine(source: ItemSource): string {
	const { line, where } = SOURCE_TEXT[source.kind];
	const text = line(source);
	return where && source.server
		? `${text} on ${placedServerName(source.server)}`
		: text;
}

/** The heading over the items of one source: "Level 42", "Contract: Rocket Man". */
export function sourceGroup(source: ItemSource): string {
	return SOURCE_TEXT[source.kind].group?.(source) ?? sourceLine(source);
}

/** The page of the source (a path on the site), or null when it has none. */
export const sourceHref = (source: ItemSource): string | null =>
	SOURCE_TEXT[source.kind].href?.(source) ?? null;

/** True for a kind whose line names the server it happened on. */
export const namesServer = (kind: ItemSourceKind): boolean =>
	SOURCE_TEXT[kind].where === true;

/** Two items were earned by the same thing exactly when their keys match. */
export const sourceKey = (source: ItemSource | null | undefined): string =>
	source
		? JSON.stringify([
				source.kind,
				source.id ?? "",
				source.name ?? "",
				source.numbers ?? [],
				source.server ?? "",
			])
		: "";

/** Families of activities that say more than their kind (`robot-head-giant`). */
const FAMILIES = ["kept-weapon", "robot-head"] as const;

/** The kind of a stored activity. Null when it does not say how: never a guess. */
export function sourceKindOf(
	activity: string | null | undefined
): ItemSourceKind | null {
	if (!activity) {
		return null;
	}
	return (
		ITEM_SOURCE_KINDS.find((kind) => kind === activity) ??
		FAMILIES.find((family) => activity.startsWith(`${family}-`)) ??
		null
	);
}

/** A stored source as the database gives it back. */
export interface StoredItemSource {
	id?: string | null;
	kind?: string | null;
	name?: string | null;
	numbers?: readonly number[] | null;
	server?: string | null;
}

/** A stored source, checked: a kind this version does not know is no source. */
export function readSource(
	stored: StoredItemSource | null | undefined
): ItemSource | null {
	const kind = sourceKindOf(stored?.kind);
	if (!(stored && kind)) {
		return null;
	}
	return {
		...(stored.id ? { id: stored.id } : {}),
		kind,
		...(stored.name ? { name: stored.name } : {}),
		...(stored.numbers?.length ? { numbers: [...stored.numbers] } : {}),
		...(stored.server ? { server: stored.server } : {}),
	};
}
