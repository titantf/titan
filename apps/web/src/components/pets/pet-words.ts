// What a player reads when the server refuses something with a pet (#1608),
// by the code of the answer. A code that is not listed keeps the server's
// own message.
import { PET_NAME_MAX } from "@hype/contracts/pets/names";

import { ApiError } from "@/lib/api-client";

const REFUSALS = {
	breed: {
		BABY: "One of these pets is still a baby.",
		BREEDING_BUSY: "You have an egg already. Hatch it first.",
		ITEM_NOT_FOUND:
			"One of these pets is no longer in your inventory, or it is wrapped.",
		LITTER_LIMIT: "One of these pets has had all of its litters.",
		NOT_FED: "One of these pets is hungry. Feed it first.",
		PET_IN_TRADE:
			"One of these pets is in an open trade offer or trade post. Close it first.",
		PRICE_CHANGED: "The price is another one now. Look at it again.",
		RELATED: "These two are family and cannot have young.",
		RESTING: "One of these pets still rests.",
		SAME_GENDER: "Pick one female and one male pet.",
		SAME_PET: "Pick two pets.",
	},
	expedition: {
		BABY: "One of these pets is still a baby.",
		EXPEDITION_BACK: "Your pets are back already. Collect what they found.",
		EXPEDITION_BUSY:
			"You have two expeditions already. Collect one of them first.",
		EXPEDITION_CLOSED: "This map is not open today. Pick another one.",
		EXPEDITION_COLLECTED: "This expedition is over already.",
		EXPEDITION_NOT_BACK: "Your pets are not back yet.",
		EXPEDITION_NOT_COLLECTED: "Collect this expedition first.",
		ITEM_NOT_FOUND:
			"One of these pets is no longer in your inventory, or it is wrapped.",
		PET_IN_TRADE:
			"One of these pets is in an open trade offer or trade post. Close it first.",
		TEAM_CHANGED:
			"Not all of these pets are in your inventory now. Pick a team.",
		TOO_HUNGRY: "One of these pets is too hungry for this trip. Feed it first.",
	},
	favourite: {
		ITEM_NOT_FOUND:
			"These pets are no longer in your inventory, or they are wrapped.",
	},
	feed: {
		ITEM_NOT_FOUND:
			"This pet is no longer in your inventory, or it is wrapped.",
		NOT_OWNED: "You have none of this food left.",
		PET_FULL: "Your pet is full. No food was used.",
	},
	hatch: {
		ITEM_GONE: "This egg was already hatched.",
		ITEM_NOT_FOUND: "This egg is no longer in your inventory.",
		ITEM_WRAPPED: "Unwrap the egg before you hatch it.",
		NOT_AN_EGG: "This item is not a pet egg.",
	},
	hatchBred: {
		EGG_HATCHED: "This egg has hatched already.",
		EGG_NOT_READY: "This egg is not ready yet.",
		ITEM_NOT_FOUND: "This egg is not yours, or it is gone.",
	},
	look: {
		INVALID_LOOK: "A pet cannot look like that. Pick another look.",
		PLUS_REQUIRED: "This look comes with Titan+.",
	},
	name: {
		INVALID_NAME: `Use up to ${PET_NAME_MAX} characters, without quotes, braces, backslashes or invisible characters.`,
		ITEM_NOT_FOUND:
			"This pet is no longer in your inventory, or it is wrapped.",
		NAME_NOT_ALLOWED: "This name is not allowed. Pick another one.",
	},
	hatchStarted: {
		EGG_HATCHED: "This egg has hatched already.",
		EGG_NOT_READY: "This egg is not ready yet.",
		EGG_TAKEN_BACK: "You took this egg back already.",
		ITEM_NOT_FOUND: "This egg is not yours, or it is gone.",
	},
	release: {
		FAVOURITE: "This pet is one of your favourites. Take the heart off first.",
		ITEM_NOT_FOUND:
			"This pet is no longer in your inventory, or it is wrapped.",
		ITEM_ON_HOLD: "This pet cannot be released yet.",
		PET_IN_TRADE:
			"This pet is in an open trade offer or trade post. Close it first.",
		PET_WORN: "You wear this pet in one of your loadouts. Take it off first.",
		RESTING: "This pet still rests from its last litter.",
	},
	stadium: {
		BABY: "One of these pets is still a baby.",
		ITEM_NOT_FOUND:
			"One of these pets is no longer in your inventory, or it is wrapped.",
		NO_PET_THERE: "You have no pet in this stadium.",
		NOT_ON_MAP:
			"You have to play on this map, on one of our servers, to do this.",
		NOT_OWNED: "You have none of this food left.",
		PET_FULL: "Your pet is full. No food was used.",
		PET_IN_TRADE:
			"One of these pets is in an open trade offer or trade post. Close it first.",
		PET_THERE: "You have a pet in this stadium already.",
		STADIUM_BARRED:
			"You lost this stadium a short while ago. Give the new holder some time.",
		STADIUM_BUSY: "Somebody else was faster. Look at the stadium again.",
		STADIUM_EMPTY: "Nobody holds this stadium. Put a pet in.",
		STADIUM_FULL: "This stadium is full.",
		STADIUM_HELD: "Somebody holds this stadium. Challenge them.",
		STADIUM_LIMIT:
			"You hold as many stadiums as you can. Call your pets back from one first.",
		STADIUM_NOT_FOUND: "No server plays this map, so it has no stadium.",
		STADIUM_OWN: "You hold this stadium yourself.",
		STADIUM_PROTECTED: "This stadium was just taken. Wait a little.",
		TOO_HUNGRY: "One of these pets is too hungry. Feed it first.",
	},
	startEgg: {
		INCUBATOR_BUSY:
			"You have started an egg of this kind already. Hatch it or take it back first.",
		ITEM_NOT_FOUND: "This egg is no longer in your inventory.",
		ITEM_WRAPPED: "Unwrap the egg before you start it.",
		NOT_A_SPECIAL_EGG: "This egg hatches at once. It needs no incubator.",
	},
	takeEggBack: {
		EGG_HATCHED: "This egg has hatched already.",
		EGG_TAKEN_BACK: "You took this egg back already.",
		ITEM_NOT_FOUND: "This egg is not yours, or it is gone.",
	},
	title: {
		ITEM_NOT_FOUND:
			"This pet or this title is no longer in your inventory, or it is wrapped.",
		ITEM_WRAPPED: "Unwrap this title before you use it.",
		NOT_A_PET_TITLE: "This item is not a pet title.",
		TITLE_NOT_EARNED: "Your pet has not earned this title yet.",
	},
} as const satisfies Record<string, Record<string, string>>;

export type PetAction = keyof typeof REFUSALS;

/** Also shown while typing, before anything is sent. */
export const PET_NAME_RULE = REFUSALS.name.INVALID_NAME;

export function petRefusal(action: PetAction, error: unknown): string {
	const texts: Readonly<Record<string, string>> = REFUSALS[action];
	const known = error instanceof ApiError ? texts[error.code ?? ""] : undefined;
	if (known) {
		return known;
	}
	return error instanceof Error && error.message
		? error.message
		: "Something went wrong. Please try again.";
}
