// The words for one copy of an item: its name and what sets it apart from the
// plain item (Shiny, Unusual, wear). The same words as the website's tiles, so
// nobody trades or lists a rare copy as a plain one. Platform-free (bun-tested).
import type { ItemCopyView } from "@hype/contracts/item-copy";
import { styledName } from "@hype/contracts/item-styles";
import { realNameLine } from "@hype/contracts/item-tags";
import { shinyName } from "@hype/contracts/shiny";
import { strangePrefix } from "@hype/contracts/strange";
import { unusualLine, unusualName } from "@hype/contracts/unusual-effects";
import { wearShort } from "@hype/contracts/weapon-wear";

export type NamedCopy = Pick<
	ItemCopyView,
	"customName" | "shiny" | "strange" | "styles" | "unusual" | "wear"
> & { name: string };

/** "Shiny Unusual Party Hat": the name with every mark that goes before it. */
export const copyName = (item: NamedCopy): string =>
	shinyName(
		item.shiny,
		`${strangePrefix(item.strange, item.customName)}${unusualName(
			item.unusual,
			styledName(item.name, item.styles, item.customName)
		)}`
	);

/** What the name does not say: "Unusual Effect: Burning Flames", "53% left". */
export function copyMarks(item: NamedCopy): string[] {
	return [
		item.customName ? realNameLine(item.name) : null,
		item.unusual ? unusualLine(item.unusual) : null,
		item.wear ? wearShort(item.wear) : null,
	].filter((mark): mark is string => mark !== null);
}
