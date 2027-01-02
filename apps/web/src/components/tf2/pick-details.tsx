"use client";

// What the item in a slot can have, under the backpack of the TF2 builder and
// of the loadout page (#1726): its quality and Strange Parts, its skin, wear and effect, a
// weapon's gold, lights and killstreak, its spells, its style and the paint of
// a cosmetic.

import { titanTauntOf } from "@hype/contracts/taunts";
import type { WeaponCounts } from "@hype/contracts/tf2-creations/active";
import { goldWeapon } from "@hype/contracts/tf2-items/gold";
import { onlyOnTitan } from "@hype/contracts/tf2-items/look";
import {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	type TeamId,
	type TfClass,
} from "@hype/tf-stage";
import { Badge } from "@hype/ui/components/badge";
import { OptionSelect } from "@hype/ui/components/option-select";
import dynamic from "next/dynamic";
import { useId } from "react";

import { Choice } from "@/components/tf2/choice";
import { ItemLookFields, LOOK_GRID, LookField } from "./item-look/item-look";
import {
	isCosmeticSlot,
	isWeaponSlot,
	type KitItem,
	lookOf,
	type SlotId,
	slotKind,
	withGold,
	withLook,
} from "./loadout-kit";
import { PaintRow } from "./paint-row";
import { QualityField } from "./quality-field";
import { SpellFields } from "./spell-fields";
import { strangeLook } from "./strange-pick";
import { TitanTauntNote } from "./titan-taunt-note";

/* Only a picked weapon has a killstreak. */
const KillstreakFields = dynamic(
	() => import("./killstreak-fields").then((m) => m.KillstreakFields),
	{ ssr: false }
);
/* Only a Strange weapon has parts. */
const StrangePartFields = dynamic(
	() => import("./strange-part-fields").then((m) => m.StrangePartFields),
	{ ssr: false }
);

interface FieldProps {
	onChange: (next: KitItem) => void;
	pick: KitItem;
}

export function PickDetails({
	catalog,
	cls,
	counts,
	onChange,
	pick,
	slot,
	team,
}: {
	catalog: ClassCatalog;
	cls: TfClass;
	/** What the player's own Strange weapons counted. */
	counts?: WeaponCounts;
	onChange: (next: KitItem) => void;
	/** Undefined while the slot is empty. */
	pick: KitItem | undefined;
	slot: SlotId;
	team: TeamId;
}) {
	if (!pick) {
		return null;
	}
	// Of a watch only the quality can be picked.
	if (slot === "pda2") {
		return <QualityField onChange={onChange} pick={pick} />;
	}
	if (titanTauntOf(pick.defindex)) {
		return <TitanTauntNote defindex={pick.defindex} />;
	}
	const kind = slotKind(slot);
	const entry = catalogItem(catalog, pick.defindex);
	const strange = strangeLook(slot, pick, counts);
	return (
		<>
			<QualityField onChange={onChange} pick={pick} strange={strange} />
			{strange ? <StrangePartFields onChange={onChange} pick={pick} /> : null}
			<ItemLookFields
				anyEffect
				item={{ defindex: pick.defindex, kind }}
				key={`${slot}-${pick.defindex}`}
				mode="owned"
				onChange={(look) => onChange(withLook(pick, look))}
				value={lookOf(pick)}
			/>
			{onlyOnTitan(kind, lookOf(pick), entry?.r) ? (
				<p className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
					<Badge variant="secondary">Titan servers only</Badge>
					TF2 itself has no such Unusual.
				</p>
			) : null}
			{isWeaponSlot(slot) ? (
				<>
					<KillstreakFields onChange={onChange} pick={pick} slot={slot} />
					<FinishFields
						lights={Boolean(entry?.l)}
						onChange={onChange}
						pick={pick}
					/>
				</>
			) : null}
			<StyleField entry={entry} onChange={onChange} pick={pick} />
			{isCosmeticSlot(slot) ? (
				<PaintRow
					onPaint={(paint) => onChange({ ...pick, paint })}
					paint={pick.paint}
					takes={entry === undefined || entry.p === 1}
					team={team}
				/>
			) : null}
			<SpellFields cls={cls} onChange={onChange} pick={pick} slot={slot} />
		</>
	);
}

/** A weapon in gold and with festive lights, each where TF2 has it so. Lights
 * that an old link put on another weapon can still be taken off. */
function FinishFields({
	lights,
	onChange,
	pick,
}: FieldProps & { lights: boolean }) {
	const { festive = false, ...bare } = pick;
	const australium = pick.australium ?? false;
	const gold = goldWeapon(pick.defindex) !== undefined;
	if (!(gold || lights || festive)) {
		return null;
	}
	return (
		<fieldset aria-label="Finish" className="flex min-w-0 flex-wrap gap-1.5">
			{gold ? (
				<Choice
					className="h-9 px-3 font-medium text-sm"
					on={australium}
					onClick={() => onChange(withGold(pick, !australium))}
				>
					Australium
				</Choice>
			) : null}
			{lights || festive ? (
				<Choice
					className="h-9 px-3 font-medium text-sm"
					on={festive}
					onClick={() => onChange(festive ? bare : { ...bare, festive: true })}
				>
					Festive
				</Choice>
			) : null}
		</fieldset>
	);
}

/** The style of an item that has more than one; TF2 counts them from 0. */
function StyleField({
	entry,
	onChange,
	pick,
}: FieldProps & { entry: CatalogEntry | undefined }) {
	const id = useId();
	const last = Math.max(0, ...Object.keys(entry?.st ?? {}).map(Number));
	if (last === 0) {
		return null;
	}
	const options = Array.from({ length: last + 1 }, (_, style) => ({
		label: `Style ${style + 1}`,
		value: String(style),
	}));
	return (
		<div className={LOOK_GRID}>
			<LookField id={id} label="Style">
				<OptionSelect
					id={id}
					onValueChange={(next) => onChange({ ...pick, style: Number(next) })}
					options={options}
					value={String(pick.style ?? 0)}
				/>
			</LookField>
		</div>
	);
}
