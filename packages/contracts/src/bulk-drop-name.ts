// The name of something a bulk job gave (#1721), the same on the site and in
// the chat line of an opening that ran by itself (#2281).
import type { BulkDrop } from "./bulk-jobs";
import { plainText } from "./colour-codes";
import { qualityName } from "./quality-name";
import { shinyName } from "./shiny";
import { unusualName } from "./unusual-effects";

/** "Unusual Fabled Team Captain", "Shiny Rare Trail". */
export const bulkDropName = (
	drop: Pick<BulkDrop, "item" | "shiny" | "unusual">
): string =>
	shinyName(
		drop.shiny,
		unusualName(
			drop.unusual,
			qualityName(drop.item.quality, plainText(drop.item.name).trim())
		)
	);
