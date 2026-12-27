// The type explanations the legacy shop pasted into the description of every
// item of a type (store_items.item_desc), found by counting the repeated
// paragraphs of each type in a copy of the production catalogue. The item
// schema upgrade (apps/server/scripts/item-schema-upgrade.ts) strips exactly
// these paragraphs; the text players see now comes once per type from
// ITEM_TYPE_EXPLANATIONS (@hype/contracts/item-schema).
//
// Only true type explanations belong here. Repeated paragraphs that say
// something about the item itself stay in its description, for example
// "This taunt effect only works when used with the Shred Alert." (which
// taunt), "This item can only be obtained from halloween loot boxes." (where
// it came from) or one family's flavour text.

/**
 * Item type to the paragraphs that were its embedded explanation. Compared
 * after whitespace and line breaks are collapsed, case-insensitively.
 */
export const LEGACY_TYPE_EXPLANATIONS: Readonly<
	Record<string, readonly string[]>
> = {
	"Battle Call": ["Replaces your Battle Cry voicelines."],
	"Chat Dye": [
		"Changes your chat color in-game.",
		"When equipped, your chat colour in-game is altered.",
	],
	"Death Cry": [
		"Vocalize your death.",
		"Has a chance to play a sound effect upon death.",
		"Has a chance to play a sound effect when dying.",
	],
	"Dispenser Theme": ["When equipped, makes your dispenser play music."],
	Emote: ["Express yourself on the battlefield."],
	"Medic Cry": ["Replaces your MEEDIIIIC! voicelines."],
	"Name Dye": [
		"Changes your name color in-game.",
		"When equipped, your name colour in-game is altered.",
	],
	REM: [
		"When equipped, has a chance of playing to everyone on the server if your team wins at the end of a round.",
	],
	"Taunt Reaction": ["Changes the sound clip of your taunt."],
	Trail: ["Leaves behind a trail when you walk."],
	Trash: ["This item has been burnt."],
	"Ubercharge Reaction": ["Plays a music clip when your Übercharge is used."],
};

/** The placeholder legacy items carry instead of a description. */
export const LEGACY_EMPTY_DESCRIPTION = "No description.";

const FILLER = /^\s*no description\.?\s*$/iu;

/** A description as players see it: the filler is no text at all (#2279). */
export const withoutFiller = (text: string): string =>
	FILLER.test(text) ? "" : text;
