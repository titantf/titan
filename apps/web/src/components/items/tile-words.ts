import { plainText } from "@hype/contracts/colour-codes";
import { styledName } from "@hype/contracts/item-styles";
import { shinyName } from "@hype/contracts/shiny";

import type { SiteItem } from "./preview/preview-from";

/**
 * What the words next to a tile say of its item. "name": the name alone.
 * "name and quality": the quality and, on a Shiny copy, "Shiny" as well.
 */
export type SaidBeside = "name" | "name and quality";

/**
 * The item's name for a screen reader, less what the words beside the tile
 * say. A present and a renamed copy keep theirs: a list shows the name of the
 * item, not the one its owner gave it.
 */
export function tileName(item: SiteItem, beside?: SaidBeside): string {
	if (!beside || item.wrap || item.customName) {
		return shinyName(
			item.shiny,
			[
				item.wrap ? null : item.quality,
				styledName(plainText(item.name), item.styles, item.customName),
			]
				.filter(Boolean)
				.join(" ")
		);
	}
	return beside === "name"
		? shinyName(item.shiny, item.quality ?? "").trim()
		: "";
}
