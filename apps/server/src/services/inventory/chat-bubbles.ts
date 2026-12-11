// Chat Bubble items (owner seq 2286): the starter set of staff phrases and
// the one-time free claim.
//
// Phrases and rarities from Designer (FROM-DESIGN-CHAT-BUBBLES, 1 Dec 2026),
// prices by Engineering after the emote and battle call prices: Common
// $1.00, Uncommon $2.00, Rare $4.00. Priced bubbles are in the shop, and the
// game's item drops pick any priced item of the rolled rarity, so they drop
// like emotes. The four free ones (price 0, not tradable, not marketable)
// are claimed once per player from the website. The December bubble is a
// Limited item with no price: staff grant it in the season.
import { DomainError } from "@hype/contracts/errors";
import { composeEffectFunction } from "@hype/contracts/item-effect-functions";
import { ItemClaimModel, StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import type { Owner } from "./items";
import { grantItems } from "./items";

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

export const STARTER_CLAIM_SET = "chat-bubble-starters";

export class ChatBubbleError extends DomainError {
	declare readonly status: 404 | 409;
	constructor(
		status: ChatBubbleError["status"],
		code: string,
		message: string
	) {
		super(status, code, message);
		this.name = "ChatBubbleError";
	}
}

/**
 * Give `owner` one copy of each free starter bubble, once per player. The
 * claim row and the copies are written in one transaction; the unique index
 * on (userId, set) refuses a second claim, also a concurrent one.
 */
export async function claimStarterBubbles(
	owner: Owner
): Promise<{ granted: string[] }> {
	const free = STARTER_BUBBLES.filter((b) => b.free);
	const defs = await StoreItemModel.find(
		{
			function: { $in: free.map(starterFunction) },
			price: 0,
			type: "Chat Bubble",
		},
		{ function: 1, name: 1 }
	).lean();
	if (defs.length !== free.length) {
		throw new ChatBubbleError(
			404,
			"STARTERS_MISSING",
			"The free chat bubbles are not set up yet. Please try again later."
		);
	}
	let claimed = false;
	try {
		await withTransaction(async (session) => {
			await ItemClaimModel.create(
				[{ set: STARTER_CLAIM_SET, userId: owner.userId }],
				{ session }
			);
			for (const def of defs) {
				// biome-ignore lint/performance/noAwaitInLoops: one session runs one operation at a time
				await grantItems(owner, def._id, 1, session, {
					cause: {
						activity: STARTER_CLAIM_SET,
						origin: "reward",
						ref: { id: String(owner.userId), type: "ItemClaim" },
					},
				});
			}
		});
	} catch (error) {
		// The unique (userId, set) index: this player claimed before.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		claimed = true;
	}
	if (claimed) {
		throw new ChatBubbleError(
			409,
			"ALREADY_CLAIMED",
			"You already have your free chat bubbles."
		);
	}
	return { granted: defs.map((d) => d.name) };
}

/** Whether `owner` has claimed the free bubbles. */
export async function hasClaimedStarterBubbles(owner: Owner): Promise<boolean> {
	return Boolean(
		await ItemClaimModel.exists({
			set: STARTER_CLAIM_SET,
			userId: owner.userId,
		})
	);
}
