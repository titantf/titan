// Item schema helpers shared by the server, web, native and the game catalog:
// one explanation per item type (instead of a copy pasted into every item's
// description) and item level ranges. The game servers get both through the
// versioned shop catalog (`catalog` server section, GET /api/game/v1/catalog).
import { GIFT_WRAP_FUNCTION } from "./gift-wrap";
import { isPetType } from "./pets";
import { TIME_CAPSULE_FUNCTION } from "./time-capsule";

export * from "./item-level";

/**
 * What every item of a type does, written once. Item descriptions keep only
 * what is special about the item itself. Keys are item types; types that
 * contain a key (such as "Limited Name Tag") use the longest matching key.
 * New types add one line here.
 */
export const ITEM_TYPE_EXPLANATIONS: Readonly<Record<string, string>> = {
	"AFK Sprite":
		"Equip it to show it over your head while you are AFK in game, in place of the moon.",
	"Art Piece":
		"One of the nine pieces of a jigsaw. Put a whole set together on the Art page and it becomes the finished artwork.",
	Artwork:
		"A finished jigsaw, framed. It shows on your profile, and you can trade and sell it.",
	Backbling:
		"Equip it to wear it on your back in game, on every class. It hides while you are cloaked or disguised.",
	Badge: "Equip it to your badge slot to show it off.",
	"Battle Call":
		"Replaces your Battle Cry voice lines. Equip it to a battle cry slot, then pick it in game from the Battle Cry voice command or by typing bc in the console.",
	"Battle Pass": "Unlocks the battle pass track for the season it belongs to.",
	Blueprint:
		"Makes what is on it on the Blueprints page, together with the parts it asks for. One craft uses it up.",
	"Bounty Head":
		"A trophy from a bounty you collected. It stays with you: it cannot be sold, traded, staked or given.",
	"Building Title":
		"Equip it to your Building Title slot to show its words in its colour above your Sentry Gun, Dispenser and Teleporters in game.",
	"Charge Reaction": "Equip it to play its sound when you charge in game.",
	"Chat Bubble":
		"Equip it to a chat bubble slot, then show its phrase above your head in game with !cb.",
	"Chat Dye": "Equip it to colour the text of your chat messages in game.",
	"Chemistry Set":
		"Start it on the Chemistry page and feed it copies of the item it names. When it is full, complete it to get one copy of that item in the set's rarity.",
	Chest:
		"Open it from your inventory to receive one random item from its collection.",
	Consumable:
		"Equip it to a consumable slot, then use it in game. Each use spends one copy.",
	"Dead Tag":
		"Equip it to show its tag instead of *DEAD* in front of your name in game chat while you are dead.",
	"Death Card":
		"Equip it to show its quote to the player who kills you in game.",
	"Death Cry": "Equip it to play its sound when you die in game.",
	"Death Ragdoll":
		"Equip it to your own body for when you die, to the players you kill, or to both. Their own Death Ragdoll goes first on their body.",
	"Description Tag":
		"Use it on an item you own to write a line on it that everyone can read. Writing again replaces the line, and you can remove it.",
	"Dispenser Theme":
		"Equip it to loop its music from every dispenser you build, until the dispenser is gone.",
	Emote:
		"Express yourself on the battlefield. Equip it to an emote slot, then show it above your head in game by typing em in the console.",
	"Entrance Theme":
		"Equip it to play its sound for everyone on the server when you join in game. It does not play again when the map changes.",
	"Event Coin": "A keepsake from a community event.",
	"Gravestone Message":
		"Equip it to leave a gravestone with its message where you die in game. Players near the stone see it above the stone.",
	"Hud Title":
		"Equip it to show its title on the target HUD of teammates who aim at you in game.",
	"Hunt Card":
		"One of the nine cards of The Hunt. Find them on Titan's game servers, or trade for them. The first player with all nine wins the hunt.",
	"Join Location":
		"Equip it to join from its place: the line that says you joined a server in game names it instead of your country.",
	"Join Message":
		"Equip it to greet the server with its message when you join in game.",
	"Join Team Message":
		"Equip it to announce its message when you join a team in game.",
	"Leave Message":
		"Equip it to say goodbye with its message when you leave a server in game.",
	"Medic Cry": "Equip it to play its sound when you call for a medic in game.",
	"Mention Sound":
		"Equip it to hear its sound when somebody mentions you, in game and on titan.tf.",
	Miscellaneous:
		"A general item. Some can be used or opened from your inventory.",
	"Name Dye": "Equip it to colour your name in chat in game.",
	"Name Tag": "Equip it to show its tag in front of your name in chat in game.",
	"Mini Hat":
		"Equip it to put it on your pet or on your Engineer buildings in game. Three hats fit on your pet and three on each building, on top of each other.",
	"Naming Tag":
		"Use it on an item you own to give it a name of your own. Naming it again replaces the name, and you can remove it.",
	"Paint Can":
		"Use it on a name tag, title, trail or backbling you own to repaint it in its colour. Painting again replaces the colour, and you can remove the paint.",
	Passive: "Works while it is in your backpack. There is nothing to equip.",
	Pet: "Equip it to your Pet slot to take it with you in game. Keep it fed: a hungry pet helps you less.",
	"Pet Egg":
		"Hatch it on the website to get one random pet. You see the odds before you hatch it, and hatching uses it up.",
	"Pet Food":
		"Feed it to a pet you own on the website. A full pet lasts 8 hours of play, and each meal uses up one copy.",
	"Pet Title":
		"Put it on one of your pets to show its words in its colour above the pet in game. You can move it to another pet or take it off, and it stays yours when the pet leaves you.",
	"Prefix Divider":
		"Equip it to put its symbols between your name and your message in game chat.",
	"Profile Theme":
		"Equip it to give your whole profile page its look: scene, colours, banner, avatar frame and name. Take it off and your own look is back.",
	REM: "Equip it to a REM slot: when your team wins a round, it can play as the round end music for everyone.",
	"Robot Head": "A trophy from a robot you met in Mann vs. Machine.",
	"Round Music":
		"Equip it to loop its music for you while you fight in game: outside your spawn room, until you die or the round ends.",
	"Round Start Music":
		"Equip it to have its music picked for everyone on the server when a round starts in game. With more owners there, one is picked at random.",
	"Say Sound":
		"Own it to play it: type its word in the game chat and everyone on the server hears it. No slot needed.",
	"Site Look":
		"Wear it on the website: open your Loadout and pick it there. It stays yours to wear for as long as you hold a copy.",
	"Site Theme":
		"Equip it to give the whole website its look: colours, paper, headings and art on every page, in the light and in the dark. Only you see it. Take it off and the normal look is back.",
	"Spawn Music":
		"Equip it to loop its music for you while you are in your team's spawn room in game. It stops when you leave.",
	"Spectator Tag":
		"Equip it to show its tag instead of *SPEC* in front of your name in game chat while you spectate.",
	"Spray Sound":
		"Equip it to play its sound in place of the spray can when you spray in game.",
	"Strange Count Transfer Tool":
		"Use it to move all kills of one Strange item you own to another Strange copy of the same item.",
	Strangifier:
		"Use it on an item you own that you can equip to make it Strange: it counts your kills while you have it equipped.",
	Taunt:
		"Own it to dance it: type its command in the game chat, or put it in one of your eight taunt slots on the loadout page and play it from !taunt. Everyone sees it.",
	"Taunt Reaction":
		"Equip it to play its track with the taunt it is made for, the Shred Alert or the Disco Fever, in game.",
	"Title Resizer":
		"Use it on a title you own to make it smaller or larger above your head. Resizing again replaces the size, and you can set the title back to its normal size.",
	"Trading Card":
		"Collect every card of a series to craft the series reward on the Trading Cards page.",
	Trail: "Equip it to leave its trail behind you while you move in game.",
	Trash: "This item has been burnt and has no use. You can delete it.",
	"Ubercharge Reaction":
		"Equip it to play its music clip when you deploy an ÜberCharge in game.",
	"Upgrade Station Music":
		"Equip it to loop its music for you while you are in an MvM upgrade station in game. It stops when you leave or the wave starts.",
	"Voice Line Message":
		"Equip it on a voice command, such as Thanks! or Nice Shot: teammates who hear you use it read its message in game chat.",
	Weapon: "Gives its weapon to the class it is made for in game.",
	"Weapon Reinforcement Kit":
		"Use it on a custom weapon at full durability to add 50% on top, up to 200%. It never fails. Repair a worn weapon first.",
	"Weapon Repair Kit":
		"Use it on a worn custom weapon you own to give it durability back. You see the exact chances first, and a failed repair never damages the weapon.",
};

const EXPLANATION_KEYS_LONGEST_FIRST = Object.keys(ITEM_TYPE_EXPLANATIONS).sort(
	(a, b) => b.length - a.length
);

/** Items that do not work like the rest of their type, by function. */
const FUNCTION_EXPLANATIONS: Readonly<Record<string, string>> = {
	// A Consumable of the shop, but never equipped or used in game (#1351).
	[GIFT_WRAP_FUNCTION]:
		"Used on the website, not in game. Each present spends one copy.",
	// A Chest, but sealed at first, and it gives both of its rolls (#2421).
	[TIME_CAPSULE_FUNCTION]:
		"Sealed for 7 days. Then open it from your inventory to receive two random items.",
};

/** The same for functions that another type may use too: "<type>/<function>". */
const TYPE_FUNCTION_EXPLANATIONS: Readonly<Record<string, string>> = {
	// Explosion: a blast, not a track (#2277).
	"Taunt Reaction/143":
		"Equip it to go off in a blast every time you taunt in game. It hurts nobody.",
};

/**
 * The shared explanation of an item type, or null when the type has none. An
 * item whose function works in its own way has its own.
 */
export function itemTypeExplanation(
	type: string | null | undefined,
	fn?: string | null
): string | null {
	if (fn && Object.hasOwn(FUNCTION_EXPLANATIONS, fn)) {
		return FUNCTION_EXPLANATIONS[fn] ?? null;
	}
	const t = (type ?? "").trim();
	if (!t) {
		return null;
	}
	const own = `${t}/${fn ?? ""}`;
	if (Object.hasOwn(TYPE_FUNCTION_EXPLANATIONS, own)) {
		return TYPE_FUNCTION_EXPLANATIONS[own] ?? null;
	}
	if (Object.hasOwn(ITEM_TYPE_EXPLANATIONS, t)) {
		return ITEM_TYPE_EXPLANATIONS[t] ?? null;
	}
	const key = EXPLANATION_KEYS_LONGEST_FIRST.find((k) => t.includes(k));
	return key ? (ITEM_TYPE_EXPLANATIONS[key] ?? null) : null;
}

/* ------------------------------- keepsakes -------------------------------- */

const KEEPSAKE_TYPE = /\b(badge|bounty head|medal)s?\b/i;

/** Types that rank contracts and earned site looks use (#2019). */
export const REWARD_TYPES = [
	"Limited Name Tag",
	"Player Title",
	"Site Look",
] as const;

/** What decides if an item is a keepsake. */
export interface KeepsakeFields {
	isGiftable?: boolean | null;
	isMarketable?: boolean | null;
	isTradable?: boolean | null;
	/** In cents. */
	price?: number | null;
	/** Only on a title that is awarded (./title-keys.ts). */
	titleKey?: string | null;
	type?: string | null;
}

/**
 * A title, name tag or site look that is only ever earned (#2019): no price,
 * and staff switched off giving, trading and the market. A switch that is not
 * set counts as on, so an item read without its switches is not one.
 */
export const isEarnedReward = (item: KeepsakeFields): boolean =>
	(REWARD_TYPES as readonly string[]).includes(item.type ?? "") &&
	!item.price &&
	item.isGiftable === false &&
	item.isMarketable === false &&
	item.isTradable === false;

/**
 * Badges, medals and bounty heads (#52) are keepsakes: their owner can never
 * delete one (#1469). So are pets (#1608), awarded titles and earned rewards
 * (#2019): any other title can be deleted.
 * It goes by the item type, so every new badge and medal is covered. Pass the
 * whole store item: without its switches an earned reward is not known.
 */
export const isKeepsakeItem = (item: KeepsakeFields): boolean =>
	KEEPSAKE_TYPE.test(item.type ?? "") ||
	isPetType(item.type) ||
	Boolean(item.titleKey) ||
	isEarnedReward(item);
