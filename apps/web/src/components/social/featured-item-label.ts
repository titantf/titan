import { plainText } from "@hype/contracts/colour-codes";
import type { FeaturedItem } from "@hype/contracts/featured-items";
import { styledName } from "@hype/contracts/item-styles";
import { strangePrefix } from "@hype/contracts/strange";
import { unusualName } from "@hype/contracts/unusual-effects";

import { headLabel } from "@/components/bounty-heads/head-text";

/**
 * What an item is called in the Featured items picker: read, searched and
 * spoken, so a name tag's colour codes are left out.
 */
export const featuredItemLabel = (
	item: Pick<
		FeaturedItem,
		"customName" | "head" | "name" | "strange" | "styles" | "unusual"
	>
): string =>
	item.head
		? headLabel(item.head)
		: plainText(
				`${strangePrefix(item.strange, item.customName)}${unusualName(
					item.unusual,
					styledName(item.name, item.styles, item.customName)
				)}`
			);
