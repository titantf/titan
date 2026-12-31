"use client";

import { shownName } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ArrowLeftIcon } from "lucide-react";
import { useState } from "react";
import { ItemGridSkeleton, ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { QueryError } from "@/components/site/query-state";
import { useT } from "@/i18n/provider";
import { EquipButton, type EquipItem } from "./equip-button";
import { EquipPanel } from "./equip-panel";
import { useLoadout, useOwnedWearables } from "./use-loadout";

/** The loadout and slot of one item, once both are known. */
function EquipStep({ item, onDone }: { item: EquipItem; onDone: () => void }) {
	const t = useT();
	const loadout = useLoadout();
	const owned = useOwnedWearables()?.items.get(item.itemId);
	if (loadout.isLoadingError) {
		return (
			<QueryError
				error={loadout.error}
				onRetry={() => loadout.refetch()}
				title={t("Couldn't load your loadout")}
			/>
		);
	}
	const all = loadout.data?.slots;
	if (!(all && owned)) {
		return <ItemGridSkeleton count={8} label={t("Loading your loadout")} />;
	}
	return (
		<EquipPanel
			copy={{ id: item.copyId ?? owned.id, itemId: item.itemId }}
			onDone={onDone}
			slots={all.filter((s) => owned.slots.includes(s.slot))}
		/>
	);
}

function EquipRow({
	item,
	onEquip,
}: {
	item: EquipItem;
	onEquip: (item: EquipItem) => void;
}) {
	return (
		<li className="flex items-center gap-3 py-2">
			<ItemTile item={item} preview={false} size={48} tooltip={false} />
			<p className="min-w-0 flex-1 truncate font-medium text-sm">
				<ColouredText text={shownName(item)} />
			</p>
			<EquipButton className="max-w-40" item={item} onEquip={onEquip} />
		</li>
	);
}

/**
 * Equip from the shop (#1498): one item asks for its loadout and slot, and
 * several bought together are a list to equip one by one. A drawer of half
 * the screen on phones.
 */
export function EquipDialog({
	items,
	onOpenChange,
	open,
}: {
	items: EquipItem[];
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	const t = useT();
	const [picked, setPicked] = useState<EquipItem | null>(null);
	const several = items.length > 1;
	const item = several ? picked : (items[0] ?? null);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="pr-8 leading-snug">
						{item ? (
							<>
								Equip <ColouredText text={shownName(item)} />
							</>
						) : (
							t("Equip your items")
						)}
					</DialogTitle>
					<DialogDescription>
						{item
							? t(
									"Pick where it goes. You can change it any time in your Loadout."
								)
							: t("Pick an item to equip it.")}
					</DialogDescription>
				</DialogHeader>
				{several && item ? (
					<Button
						className="shrink-0 justify-self-start max-md:self-start"
						onClick={() => setPicked(null)}
						size="sm"
						variant="outline"
					>
						<ArrowLeftIcon />
						{t("All items")}
					</Button>
				) : null}
				{item ? (
					<EquipStep
						item={item}
						key={item.itemId}
						onDone={() => (several ? setPicked(null) : onOpenChange(false))}
					/>
				) : (
					<ul className="shrink-0 divide-y">
						{items.map((row) => (
							<EquipRow item={row} key={row.itemId} onEquip={setPicked} />
						))}
					</ul>
				)}
			</DialogContent>
		</Dialog>
	);
}
