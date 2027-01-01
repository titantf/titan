// Generated: the standard emoji (up to Emoji 15.0) by group, for the emoji
// picker (#6344). One file per group, one line per emoji: the emoji, its name,
// words to find it by, and a "t" when it takes a skin tone. Loaded only when a
// picker opens.
//
// From Unicode's emoji-test.txt and the English CLDR 46 annotations.
// Copyright (c) 1991-2024 Unicode, Inc. Unicode License v3, SPDX: Unicode-3.0,
// https://www.unicode.org/license.txt
import { ACTIVITIES } from "./emoji-list/activities";
import { ANIMALS_AND_NATURE } from "./emoji-list/animals-and-nature";
import { FLAGS } from "./emoji-list/flags";
import { FOOD_AND_DRINK } from "./emoji-list/food-and-drink";
import { OBJECTS } from "./emoji-list/objects";
import { PEOPLE } from "./emoji-list/people";
import { SMILEYS } from "./emoji-list/smileys";
import { SYMBOLS } from "./emoji-list/symbols";
import { TRAVEL_AND_PLACES } from "./emoji-list/travel-and-places";

export const EMOJI_GROUPS: readonly { list: string; name: string }[] = [
	{ list: SMILEYS, name: "Smileys" },
	{ list: PEOPLE, name: "People" },
	{ list: ANIMALS_AND_NATURE, name: "Animals and nature" },
	{ list: FOOD_AND_DRINK, name: "Food and drink" },
	{ list: TRAVEL_AND_PLACES, name: "Travel and places" },
	{ list: ACTIVITIES, name: "Activities" },
	{ list: OBJECTS, name: "Objects" },
	{ list: SYMBOLS, name: "Symbols" },
	{ list: FLAGS, name: "Flags" },
];
