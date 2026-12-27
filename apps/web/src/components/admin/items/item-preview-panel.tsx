"use client";

import type { SaleRules } from "@hype/contracts/commerce";
import type { ItemKindId } from "@hype/contracts/staff-item-kinds";
import {
	type StaffItemValues,
	staffItemSalePrice,
} from "@hype/contracts/staff-item-registry";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ShoppingCartIcon } from "lucide-react";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ItemCard } from "@/components/commerce/item-card";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { ItemTile } from "@/components/items/item-tile";
import { ItemSoundPlayer } from "@/components/items/preview/sound-player";
import { isSoundItemType } from "@/lib/item-sounds";
import { itemImageUrl } from "@/lib/items";

import { hasChatPreview, ItemChatPreview } from "./chat-previews";
import { askedPrice, cleanItemName, cleanItemText } from "./items-format";

/** The sale rules being typed, as the shop card gets them. */
function typedRules(values: StaffItemValues): SaleRules | undefined {
	const { plusOnly, saleEndsAt, saleStartsAt, shopLimit } = values;
	if (!(plusOnly || saleEndsAt > 0 || saleStartsAt > 0 || shopLimit > 0)) {
		return;
	}
	return {
		endsAt: saleEndsAt > 0 ? new Date(saleEndsAt).toISOString() : null,
		left: null,
		limit: shopLimit > 0 ? shopLimit : null,
		plusOnly,
		startsAt: saleStartsAt > 0 ? new Date(saleStartsAt).toISOString() : null,
	};
}

/**
 * The live preview beside the editor: the item exactly as the shop card and
 * the backpack tile draw it (the same components), and for name tags and
 * dyes the chat line in the game. It follows every keystroke.
 */
export function ItemPreviewPanel({
	values,
	kind,
	retired,
}: {
	values: StaffItemValues;
	kind: ItemKindId;
	retired: boolean;
}) {
	const name = cleanItemName(values.name) || "Unnamed item";
	const description = cleanItemText(values.description);
	const image = itemImageUrl(values.image);
	const { amount: price, currency } = askedPrice(values);
	const salePrice = staffItemSalePrice(price, values.sale);
	const inShop = price > 0 && !retired;
	const sound = isSoundItemType(values.type);
	return (
		<Panel aria-label="Live preview">
			<PanelTitle hint="Updates as you type." title="Preview" />
			<div className="mt-4 space-y-5">
				<figure className="space-y-2">
					<figcaption className="text-muted-foreground text-xs">
						Shop card
					</figcaption>
					<ItemCard
						className="max-w-56"
						footer={
							inShop ? (
								<div
									className={cn(
										buttonVariants({ size: "sm", variant: "secondary" }),
										"pointer-events-none w-full"
									)}
								>
									<ShoppingCartIcon aria-hidden />
									<CurrencyAmount amount={salePrice} currency={currency} />
								</div>
							) : (
								<p className="px-0.5 text-muted-foreground text-xs">
									{retired
										? "Retired: not in the shop."
										: "Price 0: not in the shop."}
								</p>
							)
						}
						item={{
							description,
							// A sound item's play button plays the file being typed.
							effect: sound ? values.function : null,
							featured: values.featured,
							id: "preview",
							image,
							legacyId: null,
							name,
							previewable: false,
							price,
							quality: values.quality,
							sale: inShop ? values.sale : 0,
							salePrice,
							saleRules: typedRules(values),
							type: values.type,
						}}
					/>
				</figure>
				<figure className="space-y-2">
					<figcaption className="text-muted-foreground text-xs">
						Backpack tile
					</figcaption>
					<ItemTile
						item={{
							description,
							function: values.function,
							image,
							itemId: null,
							name,
							quality: values.quality,
							type: values.type,
						}}
						preview={false}
						size="lg"
						tooltip={false}
					/>
					{description ? (
						<p className="whitespace-pre-line text-muted-foreground text-xs">
							{description}
						</p>
					) : null}
				</figure>
				{sound ? (
					<figure className="space-y-2">
						<figcaption className="text-muted-foreground text-xs">
							Sound in game
						</figcaption>
						<ItemSoundPlayer
							item={{ function: values.function, type: values.type }}
							name={name}
							quality={values.quality}
						/>
						{values.function ? null : (
							<p className="text-muted-foreground text-xs">
								Enter the sound file name to hear it.
							</p>
						)}
					</figure>
				) : null}
				{hasChatPreview(kind) ? (
					<figure className="space-y-2">
						<figcaption className="text-muted-foreground text-xs">
							In game chat
						</figcaption>
						<ItemChatPreview
							fn={values.function}
							kind={kind}
							name={values.name}
						/>
						{values.function ? null : (
							<p className="text-muted-foreground text-xs">
								Pick the colour to see the chat line.
							</p>
						)}
					</figure>
				) : null}
			</div>
		</Panel>
	);
}
