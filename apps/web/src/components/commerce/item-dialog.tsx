"use client";

import { Dialog, DialogContent } from "@hype/ui/components/dialog";

import {
	EquipButton,
	useEquipDialog,
} from "@/components/inventory/equip-button";
import { BoughtNow } from "@/components/inventory/item-now-button";
import { SkeletonOf } from "@/components/site/skullet";
import { useItemReveal } from "@/components/unbox/item-reveal";
import { rolledLine } from "@/components/unbox/item-reveal-card";

import { SAMPLE_ITEM_DETAIL } from "./commerce-sample";
import { toEquipItem } from "./equip-item";
import { ItemBody } from "./item-body";
import { toastBought, useItemPurchase } from "./use-item-purchase";

/** Inspect modal (load_shop_item.php): description, Buy Now, Add to Cart, Marketplace, the item's preview. */
export function ItemDialog({
	itemId,
	onOpenChange,
	onSelect,
}: {
	itemId: string | null;
	onOpenChange: (open: boolean) => void;
	/** Open another item (a rarity variant) in the same dialog. */
	onSelect?: (itemId: string) => void;
}) {
	const itemReveal = useItemReveal();
	const equipDialog = useEquipDialog();
	const buying = useItemPurchase(itemId, (res, loaded, shown) => {
		const [bought] = res.items;
		if (
			loaded &&
			bought &&
			res.items.length === 1 &&
			loaded.id === bought.id &&
			!res.recipient
		) {
			// The item card turns over and shows the level this copy rolled
			// (#852). Many copies have a level each: a line says how many.
			const level = bought.level ?? null;
			const rolled = rolledLine(level, loaded.levelRange);
			itemReveal.reveal({
				action: (
					<>
						<BoughtNow itemId={loaded.id} size="lg" />
						<EquipButton
							item={toEquipItem(loaded)}
							onEquip={equipDialog.equip}
							size="lg"
							variant="default"
						/>
					</>
				),
				item: { ...loaded, level },
				line: rolled
					? `${rolled} It is in your inventory.`
					: "It is in your inventory.",
				title: "Bought",
			});
		} else {
			toastBought(res);
		}
		if (shown) {
			onOpenChange(false);
		}
	});

	return (
		<>
			{itemReveal.layer}
			{equipDialog.layer}
			<Dialog onOpenChange={onOpenChange} open={Boolean(itemId)}>
				<DialogContent className="sm:max-w-lg">
					<SkeletonOf
						data={buying.isPending ? null : buying.item}
						label="Loading the item"
						sample={SAMPLE_ITEM_DETAIL}
					>
						{(item) => (
							<ItemBody
								buying={buying}
								equip={
									<EquipButton
										className="w-full"
										item={toEquipItem(item)}
										onEquip={(picked) => {
											// One window at a time: Esc would close both.
											onOpenChange(false);
											equipDialog.equip(picked);
										}}
										size="default"
									/>
								}
								item={item}
								// Another rarity starts on its picture again.
								key={item.id}
								onSelect={onSelect}
							/>
						)}
					</SkeletonOf>
				</DialogContent>
			</Dialog>
		</>
	);
}
