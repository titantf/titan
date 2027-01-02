// The function of an item as the public item views carry it. A file of its own:
// it knows every sound the game plays, and the item tiles of the site, which
// read item functions with ./item-effect-functions, must not load that list.
import {
	composeEffectFunction,
	parseEffectFunction,
} from "./item-effect-functions";
import { itemEffectOf } from "./item-effects";
import { dyeColourCode } from "./name-tags";
import { publicEggFunction } from "./pets/eggs";
import { stockSoundFunction } from "./stock-sounds";

/**
 * The function a public item view carries (shop, Black Market): the stored
 * function of a valid text item (a blank one stays `#RRGGBB|`, never an
 * owner's text), of an item that plays TF2's own sound, so its tile plays it
 * without a look-up, of a pet egg, which names its odds (#2001), or of a dye,
 * whose picture is drawn in its colours. Null for every other item or an
 * invalid function.
 */
export function publicEffectFunction(item: {
	function?: string | null;
	type?: string | null;
}): string | null {
	const spec = itemEffectOf(item.type);
	if (!spec) {
		return (
			publicEggFunction(item) ?? stockSoundFunction(item) ?? dyeColourCode(item)
		);
	}
	const parsed = parseEffectFunction(spec, item.function);
	return parsed.ok ? composeEffectFunction(parsed.value) : null;
}
