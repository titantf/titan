"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { Trash2Icon } from "lucide-react";

import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";

import type { CartChange } from "./cart-change";
import { SaleRuleBadges } from "./sale-rules";
import type { Cart } from "./types";

/**
 * What is in the cart but not on sale now (#312): why it is not in the total,
 * and a way to take it out. Nothing without such an item.
 */
export function EndedCartItems({
	change,
	items,
}: {
	change: (change: CartChange) => void;
	items: Cart["ended"];
}) {
	if (!items?.length) {
		return null;
	}
	return (
		<section
			aria-labelledby="cart-ended"
			className="mb-4 space-y-2 rounded-lg bg-tint p-3"
		>
			<div className="space-y-0.5">
				<h2 className="font-medium text-sm" id="cart-ended">
					Not on sale right now
				</h2>
				<p className="text-muted-foreground text-sm">
					These items are not in your total and you do not pay for them.
				</p>
			</div>
			<ul className="space-y-2">
				{items.map(({ item, quantity }) => (
					<li className="flex items-center gap-3" key={item.id}>
						<ItemTile className="shrink-0" item={item} size="sm" />
						<div className="min-w-0 flex-1 space-y-1">
							<p className="truncate font-medium text-sm">
								<ColouredText text={shownName(item)} />
								{quantity > 1 ? ` × ${quantity}` : null}
							</p>
							<SaleRuleBadges rules={item.saleRules} small />
						</div>
						<Button
							aria-label={`Remove ${plainText(item.name)} from cart`}
							className="size-11"
							onClick={(event) => {
								keepFocusNear(event);
								change({ itemId: item.id, quantity: 0 });
							}}
							size="icon"
							variant="ghost"
						>
							<Trash2Icon />
						</Button>
					</li>
				))}
			</ul>
		</section>
	);
}
