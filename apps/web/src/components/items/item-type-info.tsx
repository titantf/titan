// Item schema details shown in the shop dialog and the inventory inspect
// dialog: the TF2 style level label and the one shared explanation of the
// item's type (written once per type on the server, not in every item).
import {
	itemLevelLabel,
	itemLevelRangeLabel,
} from "@hype/contracts/item-schema";
import { InfoIcon } from "lucide-react";

/** "Level 42 Trail" for a copy, "Level 1-100 Trail" for a definition. */
export function itemKindLabel(item: {
	level?: number | null;
	levelRange?: { max: number; min: number } | null;
	type: string;
}): string {
	if (typeof item.level === "number" && item.level > 0) {
		return itemLevelLabel(item.level, item.type);
	}
	const range = itemLevelRangeLabel(item.levelRange ?? null);
	return range ? `${range} ${item.type}` : item.type;
}

/** The type's shared explanation as a quiet note (nothing when the type has none). */
export function TypeExplanation({ text }: { text?: string | null }) {
	if (!text) {
		return null;
	}
	return (
		<p className="flex gap-2 rounded-md bg-muted/60 p-2.5 text-muted-foreground text-xs">
			<InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
			<span>{text}</span>
		</p>
	);
}
