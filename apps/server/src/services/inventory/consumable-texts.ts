// Shop texts of listed consumables that did not say what the item does (#2455, #2458, #2459, #3539, #3740, #4904).
import { StoreItemModel } from "@hype/db";

import { cleanDescription } from "./catalog";
import { invalidateStoreCatalog } from "./catalog-cache";
import {
	CHANGE_CLASS,
	MVM_TOUR_TICKET,
	RANDOM_TELEPORT,
} from "./released-items";
import { paragraphKey } from "./schema-upgrade";

export interface TextFix {
	from: string;
	function: string;
	to: string;
}

const QUEUE_CUTTER_TEXT =
	"Adds 25 queue points to self.\n\nOnly works in Freak Fortress 2, Versus Saxton Hale and Deathrun.";

export const CONSUMABLE_TEXT_FIXES: readonly TextFix[] = [
	{
		from: "Switch class on the spot, mid-round or mid-wave, without dying: pick the class from a menu and you respawn right where you stand, facing the same way, with the same share of health. Class limits still apply, and MvM handles your upgrades as with any class change. Refused and not spent while dead. Normal servers and MvM; not usable in Dodgeball, boss modes, Prop Hunt, Deathrun or Slender Fortress. In MvM on RED only.",
		function: CHANGE_CLASS.function,
		to: CHANGE_CLASS.description,
	},
	{
		from: "Switch class on the spot, mid-round or mid-wave, without dying: pick the class from a menu and you respawn right where you stand, facing the same way, with the same share of health. MvM handles your upgrades as with any class change. Refused and not spent while dead. Normal servers and MvM; not usable in Dodgeball, boss modes, Prop Hunt, Deathrun or Slender Fortress. In MvM on RED only.",
		function: CHANGE_CLASS.function,
		to: CHANGE_CLASS.description,
	},
	{
		from: "Teleports you next to a random living player, teammate or enemy, never one standing in a spawn room. You land in a free spot beside them, facing them. Refunded when nobody has room around them. Normal servers and MvM; not usable in Dodgeball, boss modes, Prop Hunt, Deathrun or Slender Fortress.",
		function: RANDOM_TELEPORT.function,
		to: RANDOM_TELEPORT.description,
	},
	{
		from: "MvM only. Arm it on RED during a mission. If your team completes the mission while you are still on RED, the ticket is used and you get a Rare Chest. A lost or restarted mission, a map change or leaving the server keeps the ticket. One armed ticket at a time.",
		function: MVM_TOUR_TICKET.function,
		to: MVM_TOUR_TICKET.description,
	},
	{
		from: "Rumored to cast the user with a bright glow. Effect expires on disconnect or when !light is entered.",
		function: "Item_GlowingDust",
		to: "Rumored to cast the user with a bright glow.\n\nEffect expires on respawn, on disconnect or when !light is entered.",
	},
	{
		from: "Continue the story with a new line of interesting events. When used, the next message sent by the user will be shown on everyone's hud.",
		function: "Item_TheDesigner",
		to: "Continue the story with a new line of interesting events.\n\nWhen used, the next message sent by the user within 60 seconds will be shown on everyone's hud. Refunded when no message comes.",
	},
	{
		from: "Adds 25 queue points to self. Only works in Freak Fortress 2 and Deathrun.",
		function: "Item_QueueCutter",
		to: QUEUE_CUTTER_TEXT,
	},
	{
		from: "Adds 25 queue points to self. Only works in Freak Fortress 2 and Versus Saxton Hale.",
		function: "Item_QueueCutter",
		to: QUEUE_CUTTER_TEXT,
	},
	{
		from: "An eternal symbol of affection and commitment and approximately two months salary. Gift wrap this and give it to someone dear, giving them the opportunity to accept your proposal and announce your happiness to the whole world.",
		function: "Item_SSfSS",
		to: "An eternal symbol of affection and commitment and approximately two months salary.\n\nMade to be gift wrapped and given to someone dear, to accept your proposal and announce your happiness to the whole world.\n\nNo live server can use it now.",
	},
	{
		from: "You will become the next juggernaut upon flipping this coin. Only works in Dodgeball.",
		function: "Item_JuggernautDisc",
		to: "You will become the next juggernaut upon flipping this coin.\n\nOnly works in Dodgeball, and no live server can use it now.",
	},
];

/** The words of a text: old items hold real or escaped line breaks in it. */
const wordsOf = (text: string | null | undefined): string =>
	paragraphKey(cleanDescription(text));

/**
 * Listed items get the new texts. Only an item with the words of the old text
 * changes, so a staff edit stays. Returns how many items changed.
 */
export async function fixConsumableTexts(): Promise<number> {
	const items = await StoreItemModel.find(
		{ function: { $in: CONSUMABLE_TEXT_FIXES.map((fix) => fix.function) } },
		{ description: 1, function: 1 }
	).lean();
	const results = await Promise.all(
		items.map((item) => {
			const fix = CONSUMABLE_TEXT_FIXES.find(
				(entry) =>
					entry.function === item.function &&
					wordsOf(entry.from) === wordsOf(item.description)
			);
			// Past the model: it would normalise the text in the filter too, and
			// that never matches a stored text with old line breaks.
			return fix
				? StoreItemModel.collection.updateOne(
						{ _id: item._id, description: item.description },
						{ $set: { description: fix.to, updatedAt: new Date() } }
					)
				: null;
		})
	);
	const changed = results.reduce(
		(sum, result) => sum + (result?.modifiedCount ?? 0),
		0
	);
	if (changed > 0) {
		invalidateStoreCatalog();
	}
	return changed;
}
