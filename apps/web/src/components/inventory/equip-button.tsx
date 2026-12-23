"use client";

import type { OwnedWearable } from "@hype/contracts/inventory";
import { siteItemOfLegacyId } from "@hype/contracts/site-items";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ShirtIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useWearFlair } from "@/components/flair/wear-button";
import { wornText } from "./equip-words";
import { useOwnedWearables } from "./use-loadout";

/* The equip step is a chunk of its own, loaded on first open. */
const EquipDialog = dynamic(
	() => import("./equip-dialog").then((m) => m.EquipDialog),
	{ ssr: false }
);

/** What the Equip button and its dialog show of an item. */
export interface EquipItem {
	/** A text item draws its own picture from it (`#RRGGBB|text`). */
	function: string | null;
	image: string;
	itemId: string;
	/** Names a site look (@hype/contracts/site-items). */
	legacyId: number | null;
	name: string;
	quality: string;
	type: string;
}

type Look = Pick<
	ComponentProps<typeof Button>,
	"className" | "size" | "variant"
>;

/** "Equip", or where the item is worn now. */
function ButtonBody({ worn }: { worn: string | null }) {
	return worn === null ? (
		<>
			<ShirtIcon />
			Equip
		</>
	) : (
		<>
			<CheckIcon />
			<span className="min-w-0 truncate">{worn}</span>
		</>
	);
}

/** A site look (#933) has no loadout: it is worn at once. */
function SiteLookEquip({ id, ...look }: Look & { id: string }) {
	const { pending, wear, worn } = useWearFlair(id);
	return (
		<Button disabled={worn || pending} onClick={wear} {...look}>
			<ButtonBody worn={worn ? "Equipped" : null} />
		</Button>
	);
}

function LoadoutEquip({
	activePreset,
	className,
	onEquip,
	owned,
	...look
}: Look & {
	activePreset: number;
	onEquip: () => void;
	owned: OwnedWearable;
}) {
	const where = wornText(owned.worn, activePreset);
	const text = where ? `Equipped · ${where}` : null;
	return (
		<Button
			className={cn("min-w-0", className)}
			onClick={onEquip}
			title={text ?? undefined}
			{...look}
		>
			<ButtonBody worn={text} />
		</Button>
	);
}

/**
 * Equip an item you own (#1498): nothing for an item you do not own or that
 * cannot be put on, and "Equipped" with the loadout and slot when it is worn.
 */
export function EquipButton({
	item,
	onEquip,
	size = "sm",
	variant = "outline",
	...look
}: Look & {
	item: EquipItem;
	/** Opens the equip step (`useEquipDialog`). */
	onEquip: (item: EquipItem) => void;
}) {
	const wearables = useOwnedWearables();
	const owned = wearables?.items.get(item.itemId);
	if (!owned) {
		return null;
	}
	const site = siteItemOfLegacyId(item.legacyId);
	return site ? (
		<SiteLookEquip id={site.id} size={size} variant={variant} {...look} />
	) : (
		<LoadoutEquip
			activePreset={wearables?.activePreset ?? 0}
			onEquip={() => onEquip(item)}
			owned={owned}
			size={size}
			variant={variant}
			{...look}
		/>
	);
}

/** The equip step of one item or several. Render `layer` once. */
export function useEquipDialog(): {
	equip: (...items: EquipItem[]) => void;
	layer: ReactNode;
} {
	const [asked, setAsked] = useState<{ id: number; items: EquipItem[] }>({
		id: 0,
		items: [],
	});
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	return {
		equip: (...items) => {
			setAsked((old) => ({ id: old.id + 1, items }));
			setOpen(true);
		},
		layer: mounted ? (
			<EquipDialog
				items={asked.items}
				key={asked.id}
				onOpenChange={setOpen}
				open={open}
			/>
		) : null,
	};
}

/** Equip what was just bought: one item at once, several from a list. */
export function EquipBought({ items }: { items: EquipItem[] }) {
	const wearables = useOwnedWearables();
	const dialog = useEquipDialog();
	const wearable = items.filter((item) => wearables?.items.has(item.itemId));
	const [first] = wearable;
	if (!first) {
		return null;
	}
	return (
		<>
			{dialog.layer}
			{wearable.length === 1 ? (
				<EquipButton
					item={first}
					onEquip={dialog.equip}
					size="default"
					variant="default"
				/>
			) : (
				<Button onClick={() => dialog.equip(...wearable)}>
					<ShirtIcon />
					Equip your items
				</Button>
			)}
		</>
	);
}
