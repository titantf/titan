// The Saxton Hale Egg works in MvM too (#288), also on Attack on Teufort, so the
// item that is on sale gets the text that says how.
import { StoreItemModel } from "@hype/db";

import { invalidateStoreCatalog } from "./catalog-cache";
import { SAXTON_HALE_EGG } from "./summon-items";

/** The text it was released with. */
export const OLD_SAXTON_EGG_TEXT =
	"Calls Saxton Hale to the map for up to 3 minutes. He fights both teams with his bare fists, and every player on the server gives him more health. Damage you deal to him counts for boss damage contracts. If he cannot come or has to leave at once, you get the egg back. One every 5 minutes on each server. Needs 3 free slots and a payload, control point, king of the hill or capture the flag map that bots can play. Not in boss modes, MvM, Attack on Teufort or Dodgeball; refused and not spent there, while a Legend or another Saxton Hale is here, while no round is running, while you are dead or while those 5 minutes run.";

/** The text that still left out Attack on Teufort. */
export const OLD_SAXTON_EGG_MVM_TEXT =
	"Calls Saxton Hale to the map for up to 3 minutes. He fights both teams with his bare fists, and every player on the server gives him more health. In MvM he takes the place of a robot of the wave and fights for the robots, so use it during a wave. Damage you deal to him counts for boss damage contracts. If he cannot come or has to leave at once, you get the egg back. One every 5 minutes on each server. Outside MvM it needs 3 free slots, no Legend on the map and a payload, control point, king of the hill or capture the flag map that bots can play. Not in boss modes, Attack on Teufort or Dodgeball; refused and not spent there, while another Saxton Hale is here, while no round or wave is running, while you are dead or while those 5 minutes run.";

/**
 * The listed Saxton Hale Egg gets the new text. Only the exact old texts are
 * replaced, so a staff edit stays. Returns how many items changed.
 */
export async function fixSaxtonEggText(): Promise<number> {
	const { modifiedCount } = await StoreItemModel.updateMany(
		{
			description: { $in: [OLD_SAXTON_EGG_TEXT, OLD_SAXTON_EGG_MVM_TEXT] },
			function: SAXTON_HALE_EGG.function,
		},
		{ $set: { description: SAXTON_HALE_EGG.description } }
	);
	if (modifiedCount > 0) {
		invalidateStoreCatalog();
	}
	return modifiedCount;
}
