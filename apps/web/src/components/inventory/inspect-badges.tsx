import { Badge } from "@hype/ui/components/badge";
import { GiftGlyph } from "@/components/items/gift-badge";
import { giftLine } from "@/components/items/gift-line";
import { itemKindLabel } from "@/components/items/item-type-info";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { UnusualPill } from "@/components/items/unusual-mark";
import type { InventoryRow } from "./types";

/** The badges under the name: kind, limited, Unusual, favourite, gift. */
export function InspectBadges({ item }: { item: InventoryRow }) {
	return (
		<>
			<Badge variant="outline">{itemKindLabel(item)}</Badge>
			<MvmOnlyBadge item={item} />
			{item.limited ? <Badge>Limited</Badge> : null}
			{item.unusual ? <UnusualPill unusual={item.unusual} /> : null}
			{item.favourite ? <Badge variant="secondary">Favourite</Badge> : null}
			{item.gift ? (
				<Badge className="gap-1" variant="secondary">
					<GiftGlyph className="text-brand-text" />
					{giftLine(item.gift)}
				</Badge>
			) : null}
		</>
	);
}
