import { shownName } from "@hype/contracts/colour-codes";
import { styledName } from "@hype/contracts/item-styles";
import { qualityBefore } from "@hype/contracts/quality-name";
import { SHINY_LABEL } from "@hype/contracts/shiny";
import { strangePrefix } from "@hype/contracts/strange";
import { unusualName } from "@hype/contracts/unusual-effects";
import type { SiteItem } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";

type Named = Pick<
	SiteItem,
	| "colouredName"
	| "customName"
	| "name"
	| "quality"
	| "shiny"
	| "strange"
	| "styles"
	| "unusual"
>;

/**
 * "Unusual Rare Party Hat": a copy's rarity and name, in its own colours, with
 * "Shiny" (#313) and the rank of a Strange copy (#316) before it. One
 * its owner named (#1358) is only that name, in quotes, as in TF2.
 */
export function ItemFullName({ item }: { item: Named }) {
	return (
		<>
			{item.shiny ? `${SHINY_LABEL} ` : null}
			{strangePrefix(item.strange, item.customName)}
			{unusualName(
				item.unusual,
				item.customName ? "" : qualityBefore(item.quality, item.name)
			)}{" "}
			<ColouredText
				text={styledName(shownName(item), item.styles, item.customName)}
			/>
		</>
	);
}
