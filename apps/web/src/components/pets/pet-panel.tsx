"use client";

import type { InventoryRow } from "@hype/contracts/inventory";
import { PET_EGG_ITEM_TYPE, PET_FOOD_ITEM_TYPE } from "@hype/contracts/pets";
import { petFoodOf } from "@hype/contracts/pets/care";
import { isPetTitleItemType } from "@hype/contracts/pets/title-item";
import { EggIcon } from "lucide-react";
import { useState } from "react";

import { ToolCard } from "@/components/tool-items/tool-cards";
import { useFlags } from "@/hooks/use-flags";

import { EggOddsNote } from "./egg-odds-note";
import { HatchDialog } from "./hatch-dialog";
import { PetCare } from "./pet-care";
import { UseOnPet } from "./use-on-pet";
import { usePetsShown } from "./use-pets-shown";

interface PetPanelProps {
	item: InventoryRow;
	onDone: () => void;
	owned: boolean;
	/** This copy can't be traded: adopted before pets were items, or on hold. */
	stays?: boolean;
}

/** An egg you own. Players under 18 cannot hatch one, as with a chest. */
function EggCard({ item, onDone }: PetPanelProps) {
	const [open, setOpen] = useState(false);
	const { minor } = useFlags();
	return minor ? (
		<div className="space-y-3">
			<p className="text-muted-foreground text-sm">
				You must be 18 or older to hatch an egg.
			</p>
			<EggOddsNote fn={item.function} type={item.type} />
		</div>
	) : (
		<ToolCard
			icon={<EggIcon aria-hidden className="size-5 shrink-0" />}
			name={item.name}
			onUse={() => setOpen(true)}
			text="Hatch it to get a random pet. You see the odds first."
			use="See odds and hatch"
		>
			<HatchDialog
				egg={item}
				onDone={onDone}
				onOpenChange={setOpen}
				open={open}
			/>
		</ToolCard>
	);
}

/** What the owner of a pet, an egg, a food or a pet title can do with it. */
export function PetActions(props: PetPanelProps) {
	const { item, onDone, stays = false } = props;
	if (item.pet) {
		return <PetCare item={item} onGone={onDone} pet={item.pet} stays={stays} />;
	}
	if (item.type === PET_EGG_ITEM_TYPE) {
		return <EggCard {...props} />;
	}
	const food = item.type === PET_FOOD_ITEM_TYPE && petFoodOf(item.function);
	if (food) {
		return <UseOnPet onDone={onDone} use={{ food }} />;
	}
	return isPetTitleItemType(item.type) ? (
		<UseOnPet onDone={onDone} use={{ titleId: item.id }} />
	) : null;
}

/**
 * The pet part of the item window (#1608), for staff only until pets are
 * public. Someone else's egg shows its odds only.
 */
export function PetPanel(props: PetPanelProps) {
	const shown = usePetsShown();
	if (!shown) {
		return null;
	}
	return props.owned ? (
		<PetActions {...props} />
	) : (
		<EggOddsNote fn={props.item.function} type={props.item.type} />
	);
}
