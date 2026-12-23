// Chat Bubble items (owner seq 2286): the starter set of staff phrases.
//
// Phrases and rarities from Designer (FROM-DESIGN-CHAT-BUBBLES, 1 Dec 2026),
// prices by Engineering after the emote and battle call prices: Common
// $1.00, Uncommon $2.00, Rare $4.00. Priced bubbles are in the shop, and the
// game's item drops pick any priced item of the rolled rarity, so they drop
// like emotes. The four free ones (price 0, not tradable, not marketable)
// were a one-time gift from the website until #1498: players who took them
// keep them, nobody gets new ones. The December bubble is a Limited item with
// no price: staff grant it in the season.
import { composeEffectFunction } from "@hype/contracts/item-effect-functions";

export interface StarterBubble {
	free?: boolean;
	group: "Calls" | "Manners" | "Hangout" | "Banter" | "Season";
	phrase: string;
	/** Cents; 0 for free and seasonal bubbles. */
	price: number;
	quality: "Common" | "Uncommon" | "Rare" | "Epic";
	/** "Limited Chat Bubble" for the seasonal one. */
	type: "Chat Bubble" | "Limited Chat Bubble";
}

const common = (
	group: StarterBubble["group"],
	phrase: string,
	free = false
): StarterBubble => ({
	free,
	group,
	phrase,
	price: free ? 0 : 100,
	quality: "Common",
	type: "Chat Bubble",
});
const priced = (
	group: StarterBubble["group"],
	quality: "Uncommon" | "Rare",
	phrase: string
): StarterBubble => ({
	group,
	phrase,
	price: quality === "Rare" ? 400 : 200,
	quality,
	type: "Chat Bubble",
});

/** The 24 starter phrases and the December one. */
export const STARTER_BUBBLES: readonly StarterBubble[] = [
	common("Calls", "Push now!", true),
	common("Calls", "Fall back!"),
	common("Calls", "Spy behind us!"),
	common("Calls", "Sentry ahead"),
	common("Calls", "Need a Medic here"),
	common("Calls", "Uber ready"),
	common("Calls", "On my way"),
	common("Calls", "Hold this point"),
	common("Manners", "gg", true),
	common("Manners", "Nice shot!", true),
	common("Manners", "Thanks!", true),
	common("Manners", "Sorry, my bad"),
	common("Manners", "Good luck, have fun"),
	common("Manners", "Well played"),
	priced("Hangout", "Uncommon", "Friendly!"),
	priced("Hangout", "Uncommon", "Conga?"),
	priced("Hangout", "Uncommon", "Trade?"),
	priced("Hangout", "Uncommon", "brb"),
	priced("Banter", "Rare", "Skill issue"),
	priced("Banter", "Rare", "Calculated."),
	priced("Banter", "Rare", "I meant to do that"),
	priced("Banter", "Rare", "Not like this..."),
	priced("Banter", "Rare", "You again?"),
	priced("Banter", "Rare", "Hats over skill"),
	{
		group: "Season",
		phrase: "Merry Smissmas!",
		price: 0,
		quality: "Epic",
		type: "Limited Chat Bubble",
	},
];

/** The item function of a starter bubble (white, the game draws it red). */
export const starterFunction = (b: StarterBubble): string =>
	composeEffectFunction({ color: "#FFFFFF", text: b.phrase });

/** The store item fields of a starter bubble (the upsert of scripts/chat-bubbles-seed.ts). */
export function starterItemFields(b: StarterBubble) {
	const sellable = b.price > 0;
	return {
		description: "",
		function: starterFunction(b),
		image: "",
		isGiftable: sellable,
		isMarketable: sellable,
		isTradable: sellable,
		name: b.phrase,
		price: b.price,
		quality: b.quality,
		type: b.type,
	};
}
