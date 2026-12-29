"use client";

import { titanLook } from "@hype/contracts/avatar-look";
import type { OwnedWearable } from "@hype/contracts/inventory";
import { isPoseKind } from "@hype/contracts/poses";
import {
	siteItemOfFunction,
	siteItemOfLegacyId,
} from "@hype/contracts/site-items";
import {
	type WardrobeKind,
	wardrobeKindOf,
} from "@hype/contracts/wardrobe-catalog";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ShirtIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ComponentProps, type ReactNode, useState } from "react";
import { useMyWardrobe } from "@/components/commerce/use-site-shop";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useWearFlair } from "@/components/flair/wear-button";
import { useWearWardrobe } from "@/components/wardrobe/use-wear-wardrobe";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { toast } from "@/lib/toast";
import { type NamedPreset, wornText } from "./equip-words";
import { useQuickEquip } from "./quick-equip";
import { useOwnedWearables } from "./use-loadout";
import { type BriefWorn, WornWords } from "./worn-words";

/* The equip step is a chunk of its own, loaded on first open. */
const EquipDialog = dynamic(
	() => import("./equip-dialog").then((m) => m.EquipDialog),
	{ ssr: false }
);

/** What the Equip button and its dialog show of an item. */
export interface EquipItem {
	/** The very copy to put on. Without it: one of the player's. */
	copyId?: string;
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
function ButtonBody({ worn }: { worn: ReactNode }) {
	const t = useT();
	return worn === null ? (
		<>
			<ShirtIcon />
			{t("Equip")}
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
	const t = useT();
	const { pending, wear, worn } = useWearFlair(id);
	return (
		<Button busy={pending} disabled={worn} onClick={wear} {...look}>
			<ButtonBody worn={worn ? t("Equipped") : null} />
		</Button>
	);
}

/** A site look of the Wardrobe: the player's figure wears it at once, and an
 * Unusual or a pose their avatar too (#1897, #1969). */
function WardrobeEquip({
	id,
	kind,
	...look
}: Look & { id: string; kind: WardrobeKind }) {
	const t = useT();
	const wear = useWearWardrobe();
	const { data } = useMyWardrobe();
	const { data: me } = useMe();
	const has3dAvatar = titanLook(me?.profile?.avatar) !== null;
	const worn = data?.equipped[kind] === id;
	let where = t("It shows on your profile.");
	if (kind === "unusual") {
		where = t("It shows on your avatar and your profile.");
	} else if (isPoseKind(kind) && has3dAvatar) {
		where = t("It shows on your profile, and on your avatar in a moment.");
	}
	const put = () =>
		wear.mutate(
			{ itemId: id, kind },
			{
				onSuccess: () =>
					toast.success(t("Equipped"), {
						description: where,
					}),
			}
		);
	return (
		<Button disabled={worn} onClick={put} {...look}>
			<ButtonBody worn={worn ? t("Equipped") : null} />
		</Button>
	);
}

/** One press puts it on (#2030); worn already, it opens the equip step. */
function LoadoutEquip({
	activePreset,
	brief,
	className,
	copyId,
	onEquip,
	owned,
	presets,
	...look
}: Look & {
	activePreset: number;
	brief: BriefWorn;
	copyId: string | undefined;
	onEquip: () => void;
	owned: OwnedWearable;
	presets: readonly NamedPreset[];
}) {
	const t = useT();
	const where = wornText(owned.worn, activePreset, presets);
	const { busy, equip, ready } = useQuickEquip();
	const { id, itemId, slots } = owned;
	const press = () => {
		if (where) {
			onEquip();
		} else {
			equip({ id: copyId ?? id, itemId }, slots, onEquip);
		}
	};
	return (
		<Button
			busy={busy}
			className={cn("min-w-0", className)}
			onClick={press}
			onFocus={where ? undefined : ready}
			onPointerEnter={where ? undefined : ready}
			title={where ? t("Equipped · {where}", { where }) : undefined}
			{...look}
		>
			<ButtonBody
				worn={
					where ? (
						<WornWords brief={brief} label={t("Equipped")} where={where} />
					) : null
				}
			/>
		</Button>
	);
}

/**
 * Equip an item you own (#1498): nothing for an item you do not own or that
 * cannot be put on, and "Equipped" with the loadout and slot when it is worn.
 */
export function EquipButton({
	brief = false,
	item,
	onEquip,
	size = "sm",
	variant = "outline",
	...look
}: Look & {
	/**
	 * Only "Equipped" on a phone, where a row has no room for the slot, or
	 * "always" where it never has any, as on a shop tile.
	 */
	brief?: BriefWorn;
	item: EquipItem;
	/** Opens the equip step (`useEquipDialog`), when there is a choice to make. */
	onEquip: (item: EquipItem) => void;
}) {
	const wearables = useOwnedWearables();
	const owned = wearables?.items.get(item.itemId);
	if (!owned) {
		return null;
	}
	// TF2's own looks have no number of ours, only a function.
	const site =
		siteItemOfLegacyId(item.legacyId) ?? siteItemOfFunction(item.function);
	const kind =
		site?.source === "wardrobe" ? wardrobeKindOf(site.id) : undefined;
	if (site && kind) {
		return (
			<WardrobeEquip
				id={site.id}
				kind={kind}
				size={size}
				variant={variant}
				{...look}
			/>
		);
	}
	return site ? (
		<SiteLookEquip id={site.id} size={size} variant={variant} {...look} />
	) : (
		<LoadoutEquip
			activePreset={wearables?.activePreset ?? 0}
			brief={brief}
			copyId={item.copyId}
			onEquip={() => onEquip(item)}
			owned={owned}
			presets={wearables?.presets ?? []}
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
	const t = useT();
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
					{t("Equip your items")}
				</Button>
			)}
		</>
	);
}
