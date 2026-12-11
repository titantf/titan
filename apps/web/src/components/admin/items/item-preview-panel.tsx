"use client";

import type { ItemKindId } from "@hype/contracts/staff-item-kinds";
import type { StaffItemValues } from "@hype/contracts/staff-item-registry";
import { staffItemSalePrice } from "@hype/contracts/staff-item-registry";
import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { ShoppingCartIcon } from "lucide-react";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ItemCard } from "@/components/commerce/item-card";
import { ItemTile } from "@/components/inventory/item-tile";
import { itemImageUrl } from "@/lib/items";

import { hasChatPreview, ItemChatPreview } from "./chat-previews";
import { cleanItemName, cleanItemText, priceLabel } from "./items-format";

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
	const salePrice = staffItemSalePrice(values.price, values.sale);
	const inShop = values.price > 0 && !retired;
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
									{priceLabel(salePrice, values.function)}
								</div>
							) : (
								<p className="text-muted-foreground px-0.5 text-xs">
									{retired
										? "Retired: not in the shop."
										: "Price 0: not in the shop."}
								</p>
							)
						}
						item={{
							description,
							featured: values.featured,
							id: "preview",
							image,
							legacyId: null,
							name,
							previewable: false,
							price: values.price,
							quality: values.quality,
							sale: inShop ? values.sale : 0,
							salePrice,
							type: values.type,
						}}
					/>
				</figure>
				<figure className="space-y-2">
					<figcaption className="text-muted-foreground text-xs">
						Backpack tile
					</figcaption>
					<ItemTile
						item={{ description, image, name, quality: values.quality }}
						size="lg"
						tooltip={false}
					/>
					{description ? (
						<p className="text-muted-foreground text-xs whitespace-pre-line">
							{description}
						</p>
					) : null}
				</figure>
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
