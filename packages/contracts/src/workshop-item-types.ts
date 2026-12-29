// What the Workshop does with every item type (#1344): made in the Item
// Designer, sent with the normal form (which files, and what staff do before
// it can be sold), or not taken from players, and why. The form's list and its
// help, the API's checks and the accept all read this one record.
//
// SHOP_DECISIONS needs an entry for every type the shop sells, so a new one does
// not compile until someone decides. workshop-item-types.test.ts asks the same of
// the types that are never sold.
//
// Pure data: web and the server import this file.
import { SHOP_ITEM_TYPES, type ShopItemType } from "./item-types";

/** Made in the Item Designer (./workshop-designer), never typed in the form. */
interface DesignerDecision {
	how: "designer";
}

/** Sent with the normal form. */
export interface FormDecision {
	/** The File URL of the form, or null when the picture is all there is. */
	file: { help: string; required: boolean } | null;
	how: "form";
	/** What its picture shows. Every type of the form needs one. */
	picture: string;
	/**
	 * What staff do before it can be sold, or null when an accept lists it
	 * right away. One full sentence: moderators read it.
	 */
	staffStep: string | null;
}

/** Not taken from players. */
interface ClosedDecision {
	how: "closed";
	/** Why, in one full sentence: players read it. */
	reason: string;
}

export type WorkshopItemDecision =
	| ClosedDecision
	| DesignerDecision
	| FormDecision;

const DESIGNER: DesignerDecision = { how: "designer" };
const closed = (reason: string): ClosedDecision => ({ how: "closed", reason });

/** Art that TF2 loads as a material. */
const MATERIAL_FILES =
	"The file the studio makes for you, or a link to a .zip with the .vtf and .vmt or a transparent PNG.";

const WEAPON: FormDecision = {
	file: {
		help: "A link to a .zip with the compiled model (.mdl and its parts) and its materials (.vtf and .vmt).",
		required: true,
	},
	how: "form",
	picture: "The weapon on its own, on a transparent background.",
	staffStep:
		"Its model goes into the game files first, and staff set what it does.",
};

const SHOP_DECISIONS: Readonly<Record<ShopItemType, WorkshopItemDecision>> = {
	"AFK Sprite": {
		file: { help: MATERIAL_FILES, required: true },
		how: "form",
		picture: "The sprite as it looks over a player's head.",
		staffStep: "Its sprite goes into the game files first.",
	},
	Backbling: closed(
		"Its place on all nine classes is set in the game plugin, one model at a time."
	),
	Badge: DESIGNER,
	"Battle Call": DESIGNER,
	"Battle Pass": closed("A battle pass is a season with its own rewards."),
	"Building Title": DESIGNER,
	"Charge Reaction": DESIGNER,
	"Chat Bubble": DESIGNER,
	"Chat Dye": DESIGNER,
	Chest: closed(
		"A chest is a list of drops with odds. Send in an item for its drops."
	),
	// Also halloween spells, gift wrap and boosters: each is a function of the game.
	Consumable: closed("What it does when used is built into the game."),
	"Dead Tag": DESIGNER,
	"Death Card": DESIGNER,
	"Death Cry": DESIGNER,
	"Death Ragdoll": DESIGNER,
	"Description Tag": closed("What it does when used is built into the site."),
	"Dispenser Theme": DESIGNER,
	Emote: DESIGNER,
	"Entrance Theme": closed(
		"These are sounds TF2 already has. Make a Battle Cry with your own sound instead."
	),
	"Event Coin": closed("It is handed out for taking part in an event."),
	"Gravestone Message": DESIGNER,
	"Hud Title": DESIGNER,
	"Join Location": closed(
		"Staff write the places, so that nobody can pose as a real one."
	),
	"Join Message": DESIGNER,
	"Join Team Message": DESIGNER,
	"Leave Message": DESIGNER,
	"Limited Name Tag": closed(
		"Staff release these in a limited number. Make a Name Tag instead."
	),
	"Medic Cry": DESIGNER,
	"Mention Sound": DESIGNER,
	// Also currency: gift cards, EXP packs, tickets and Titan Plus gifts.
	Miscellaneous: closed(
		"These are tickets, gift cards and other items worth credits, or they do something built into the site."
	),
	"Name Dye": DESIGNER,
	"Name Tag": DESIGNER,
	"Naming Tag": closed("What it does when used is built into the site."),
	"Paint Can": DESIGNER,
	Passive: closed("What it does while worn is built into the game."),
	"Mini Hat": closed(
		"Its size is measured for the game plugins, one TF2 hat at a time."
	),
	"Pet Egg": closed("What hatches from it is built into the site."),
	"Pet Food": closed("How it feeds a pet is built into the site."),
	"Pet Title": closed(
		"Staff write the words. Make a Title or a Building Title instead."
	),
	"Player Title": DESIGNER,
	"Prefix Divider": DESIGNER,
	"Profile Theme": {
		file: {
			help: "Optional: a link to your drawings or files of its parts.",
			required: false,
		},
		how: "form",
		picture: "A profile with the whole theme on it.",
		staffStep: "Staff build the theme into the website first.",
	},
	REM: DESIGNER,
	"Round Music": closed(
		"This is music TF2 already has. Make a REM or Spawn Music with your own song instead."
	),
	"Round Start Music": closed(
		"This is music TF2 already has. Make a REM or Spawn Music with your own song instead."
	),
	"Say Sound": closed(
		"These are sounds TF2 already has. Make a Battle Cry with your own sound instead."
	),
	"Signature Name Tag": closed("It is signed by a member of the team."),
	"Site Look": {
		file: {
			help: "Optional: a link to the drawing or files of the look.",
			required: false,
		},
		how: "form",
		picture:
			"The hat, pose or other look as it is worn on the website. Nameplates, avatar frames and name styles are made in the Item Designer.",
		staffStep: "Staff build the look into the website first.",
	},
	"Site Theme": {
		file: {
			help: "Optional: a link to your drawings or files of its parts.",
			required: false,
		},
		how: "form",
		picture: "A page of the website with the whole theme on it.",
		staffStep: "Staff build the theme into the website first.",
	},
	"Spawn Music": DESIGNER,
	"Spectator Tag": DESIGNER,
	"Spray Sound": closed(
		"These are sounds TF2 already has. Make a Battle Cry with your own sound instead."
	),
	"Strange Count Transfer Tool": closed(
		"What it does when used is built into the site."
	),
	Strangifier: closed("What it does when used is built into the site."),
	Taunt: {
		file: {
			help: "A link to a .zip with the animation (.smd or .dmx) and its sound. Name the author and the licence in the description.",
			required: true,
		},
		how: "form",
		picture: "A moment of the taunt.",
		staffStep: "Its animation goes into the game files first.",
	},
	"Taunt Reaction": DESIGNER,
	"Title Resizer": closed("What it does when used is built into the site."),
	"Trading Card": closed("Cards come out in sets that staff number."),
	Trail: DESIGNER,
	Trash: closed("The game drops it, and it is worth nothing on purpose."),
	"Ubercharge Reaction": DESIGNER,
	"Upgrade Station Music": DESIGNER,
	"Voice Line Message": closed(
		"Staff write the messages, so that nobody can fake a warning."
	),
	Weapon: WEAPON,
	"Weapon Reinforcement Kit": closed(
		"What it does when used is built into the site."
	),
	"Weapon Repair Kit": closed("What it does when used is built into the site."),
};

/** The types players own but no shop sells (./inventory-types). */
const UNSOLD_DECISIONS: Readonly<Record<string, ClosedDecision>> = {
	"Art Piece": closed("The game drops it, as a part of an artwork."),
	Artwork: closed("It is made from its nine art pieces."),
	Blueprint: closed("The game drops it, for crafting."),
	"Bounty Head": closed("It is earned by winning a bounty."),
	"Chemistry Set": closed("The game drops it, with a recipe of its own."),
	"Crafting Material": closed("The game drops it, for crafting."),
	Display: closed("It only shows something and cannot be sold."),
	"Hunt Card": closed("It is found in a hunt on the game servers."),
	Medal: closed("It is earned in campaigns and events."),
	Other: closed("It is an old item without a type of its own."),
	Pet: closed("It hatches from a Pet Egg."),
	"Robot Head": closed("It is earned in game, from robots and bosses."),
};

export interface UpcomingCategory {
	decision: FormDecision;
	/** Open in the Workshop once true. */
	launched: boolean;
	/** The stored item type. */
	name: string;
}

/**
 * Types that are on their way, hidden from the Workshop until launch. To open
 * one, set `launched: true`: the form, the API, the review, the filters and
 * the Item Editor's list of types follow (the tests turn it on to prove it).
 */
export const UPCOMING_CATEGORIES: readonly UpcomingCategory[] = [
	// Weapons kept from MvM have this type already (#1348); players' own do not
	// exist yet (#886).
	{ decision: WEAPON, launched: false, name: "Custom Weapon" },
];

/**
 * What the Workshop does with an item type. Null for a type it does not know,
 * and for one that is still hidden.
 */
export function workshopDecisionOf(
	type: string,
	upcoming: readonly UpcomingCategory[] = UPCOMING_CATEGORIES
): WorkshopItemDecision | null {
	if (Object.hasOwn(SHOP_DECISIONS, type)) {
		return SHOP_DECISIONS[type as ShopItemType];
	}
	if (Object.hasOwn(UNSOLD_DECISIONS, type)) {
		return UNSOLD_DECISIONS[type] ?? null;
	}
	return upcoming.find((c) => c.launched && c.name === type)?.decision ?? null;
}

/** The types open for submissions: the shop's in its order, then launched ones. */
export function openItemTypes(
	upcoming: readonly UpcomingCategory[] = UPCOMING_CATEGORIES
): string[] {
	const types = new Set<string>([
		...SHOP_ITEM_TYPES,
		...upcoming.map((c) => c.name),
	]);
	return [...types].filter((type) => {
		const decision = workshopDecisionOf(type, upcoming);
		return decision !== null && decision.how !== "closed";
	});
}
