// The "MvM only" note (#1074, #295): the MvM Cash Pack and MvM Tour Ticket work
// on MvM servers only, so the shop card, the shop dialog, the inventory
// dialog, bundles, the cart and the Supply Store say so next to its other tags.
import { isMvmOnlyItem } from "@hype/contracts/item-modes";
import { Badge } from "@hype/ui/components/badge";

/** "MvM only" badge, or nothing for an item that works everywhere. */
export function MvmOnlyBadge({
	item,
	className,
}: {
	item: { function?: string | null; legacyId?: number | string | null };
	className?: string;
}) {
	if (!isMvmOnlyItem(item)) {
		return null;
	}
	return (
		<Badge className={className} variant="outline">
			MvM only
		</Badge>
	);
}
