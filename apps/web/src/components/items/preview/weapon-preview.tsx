"use client";

// A weapon kept in MvM (#1348) as its class carries it, in 3D: the player of
// the Weapons card (inventory/weapon-merc.tsx) with this copy's weapon. The
// copy's own details say which weapon it is. One without a 3D model says so:
// the stock weapon is never shown in its place.
import type { ItemDetails, ItemWeapon } from "@hype/contracts/item-details";
import {
	type WeaponClass,
	weaponClassOf,
} from "@hype/contracts/weapon-loadout";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useEffect } from "react";

import { WeaponMerc } from "@/components/inventory/weapon-merc";
import { hasWeaponModel } from "@/components/inventory/weapon-merc-spec";
import { useCatalog } from "@/components/tf2/use-catalog";

import { useStageControl } from "../inspect/stage-control";
import { useItemDetails } from "../item-details";

/** The stage's height, the same while it loads. */
const HEIGHT = "h-[var(--stage-h,18rem)] w-full";

function NoModel({ className }: { className?: string }) {
	// The item viewer says it in its own words, under the item's picture.
	const control = useStageControl();
	useEffect(() => control?.report("failed"), [control]);
	return control ? null : (
		<p className={cn("text-muted-foreground text-sm", className)}>
			This weapon can't be shown in 3D.
		</p>
	);
}

function HeldWeapon({
	body,
	className,
	cls,
	defindex,
	name,
	slot,
}: {
	body: ItemWeapon["body"];
	className?: string;
	cls: WeaponClass;
	defindex: number;
	name: string;
	slot: number;
}) {
	const { catalog } = useCatalog(cls.id);
	if (catalog && !hasWeaponModel(catalog, cls.id, slot, defindex)) {
		return <NoModel className={className} />;
	}
	return (
		<figure className={cn("m-0 grid gap-1.5", className)}>
			<WeaponMerc
				body={body}
				className={HEIGHT}
				cls={cls}
				holding={name}
				items={[]}
				kept={{ [slot]: defindex }}
				slot={slot}
			/>
			{/* Only with the 3D player: the still holds no weapon. */}
			<figcaption className="invisible text-muted-foreground text-xs [[data-merc=ready]~&]:visible">
				<span className="[[data-figure=robot]~figcaption>&]:hidden">
					On the {cls.name}.{" "}
					<span className="in-[.item-inspect]:hidden">Drag to turn. </span>
					Its stats don't change how it looks here.
				</span>
				<span className="hidden [[data-figure=robot]~figcaption>&]:inline">
					You look like this with it in your hands.
					<span className="in-[.item-inspect]:hidden"> Drag to turn.</span>
				</span>
			</figcaption>
		</figure>
	);
}

export function WeaponPreview({
	className,
	known,
	name,
	serial,
}: {
	className?: string;
	/** The copy's details, where the page has them already. */
	known?: ItemDetails;
	name: string;
	serial: number | null | undefined;
}) {
	const { details, loading } = useItemDetails(serial, known);
	if (loading) {
		return <Skeleton className={cn(HEIGHT, "rounded-xl", className)} />;
	}
	const weapon = details?.weapon;
	const cls = weapon ? weaponClassOf(weapon.classType) : undefined;
	if (!(weapon && cls) || weapon.defindex === null) {
		return <NoModel className={className} />;
	}
	return (
		<HeldWeapon
			body={weapon.body}
			className={className}
			cls={cls}
			defindex={weapon.defindex}
			name={name}
			slot={weapon.slot}
		/>
	);
}
