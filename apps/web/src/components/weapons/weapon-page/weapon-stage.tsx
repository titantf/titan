"use client";

// A weapon of the Weapondex (#4586) in the hands of a class that carries it,
// in 3D. TF2's picture stands there until the 3D is drawn, and for good when
// the weapon has no model or the device shows no 3D.
import {
	WEAPON_CLASSES,
	type WeaponClass,
} from "@hype/contracts/weapon-classes";
import type { WeaponPlace } from "@hype/contracts/weapons/dex";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import { WeaponMerc } from "@/components/inventory/weapon-merc";
import { hasWeaponModel } from "@/components/inventory/weapon-merc-spec";
import { useCatalog } from "@/components/tf2/use-catalog";
import { WeaponPicture } from "@/components/weapons/weapon-picture";

import { noStageText } from "./weapon-words";

/** The slots the 3D player can hold a weapon of. */
const STAGE_SLOTS = [0, 1, 2] as const;
const STAGE = "h-72 w-full sm:h-96";

function ClassSwitch({
	classes,
	onPick,
	picked,
}: {
	classes: readonly WeaponClass[];
	onPick: (cls: WeaponClass) => void;
	picked: WeaponClass;
}) {
	return (
		<fieldset className="flex flex-wrap justify-center gap-1">
			<legend className="sr-only">Class</legend>
			{classes.map((cls) => (
				<button
					aria-label={cls.name}
					aria-pressed={cls.id === picked.id}
					className={cn(
						"grid size-10 place-items-center rounded-lg transition hover:bg-tint-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
						cls.id === picked.id && "bg-tint-strong ring-1 ring-foreground/30"
					)}
					key={cls.id}
					onClick={() => onPick(cls)}
					title={cls.name}
					type="button"
				>
					<ClassIcon className="size-7" tfClass={cls.id} />
				</button>
			))}
		</fieldset>
	);
}

/** The weapon on one class, or its picture. */
function OnClass({
	cls,
	id,
	name,
}: {
	cls: WeaponClass;
	id: number;
	name: string;
}) {
	const { catalog, state } = useCatalog(cls.id);
	const slot = catalog
		? STAGE_SLOTS.find((one) => hasWeaponModel(catalog, cls.id, one, id))
		: undefined;
	// As round as the stage that takes its place.
	const picture = (
		<WeaponPicture
			className="size-full rounded-xl"
			id={id}
			name={name}
			priority
		/>
	);
	return (
		<figure className="m-0 grid grid-cols-1 gap-1.5">
			{slot === undefined ? (
				<>
					<div className={STAGE}>{picture}</div>
					<figcaption className="text-center text-muted-foreground text-xs">
						{noStageText(state)}
					</figcaption>
				</>
			) : (
				<>
					<WeaponMerc
						body={null}
						className={STAGE}
						cls={cls}
						holding={name}
						items={[]}
						kept={{ [slot]: id }}
						slot={slot}
						still={picture}
					/>
					<figcaption className="invisible text-center text-muted-foreground text-xs [[data-merc=ready]~&]:visible">
						{name} on the {cls.name}. Drag to turn.
					</figcaption>
				</>
			)}
		</figure>
	);
}

export function WeaponStage({
	id,
	name,
	places,
}: {
	id: number;
	name: string;
	places: readonly WeaponPlace[];
}) {
	const classes = WEAPON_CLASSES.filter((one) =>
		places.some(({ cls }) => cls === one.id)
	);
	const [picked, setPicked] = useState<WeaponClass | undefined>(classes[0]);
	return (
		<section
			aria-label="Preview"
			className="min-w-0 space-y-3 self-start rounded-xl bg-card p-4"
		>
			{picked ? (
				<OnClass cls={picked} id={id} name={name} />
			) : (
				<div className={STAGE}>
					<WeaponPicture className="size-full" id={id} name={name} priority />
				</div>
			)}
			{picked && classes.length > 1 ? (
				<ClassSwitch classes={classes} onPick={setPicked} picked={picked} />
			) : null}
		</section>
	);
}
