"use client";

// The weapons of a loadout preset (#1349): per class, the primary, secondary
// and melee are the player's own TF2 weapons, unless they pick a weapon they
// kept in MvM there. The game server gives the picked ones on spawn and at a
// resupply locker.

import {
	LOADOUT_WEAPON_SLOTS,
	WEAPON_CLASSES,
	type WeaponClass,
	type WeaponCopy,
} from "@hype/contracts/weapon-loadout";
import { cn } from "@hype/ui/lib/utils";
import { SwordsIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { WeaponWearLine, wearText } from "@/components/items/weapon-wear";
import { QueryError } from "@/components/site/query-state";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { ClassPicker } from "@/components/tf2/class-picker";
import { Tf2ItemTile } from "@/components/tf2/item-tile";

import { ownWeaponOf, useOwnTf2Weapons } from "./own-tf2-weapons";
import {
	pickedIn,
	useSetWeapon,
	useWeaponLoadout,
	weaponImage,
} from "./use-weapon-loadout";

/* The weapon picker is a dialog: a chunk of its own, loaded on first open. */
const WeaponPicker = dynamic(
	() => import("./weapon-picker").then((m) => m.WeaponPicker),
	{ ssr: false }
);

const keptWords = (count: number): string => {
	if (count === 0) {
		return "No kept weapons";
	}
	return `${count} kept ${count === 1 ? "weapon" : "weapons"}`;
};

function WeaponPicture({
	copy,
	ownIcon,
}: {
	copy: WeaponCopy | null;
	ownIcon?: string;
}) {
	if (copy) {
		return (
			<span
				className="item-frame flex size-20 items-center justify-center overflow-hidden p-1.5"
				{...itemFrame(copy.quality)}
			>
				<ItemImg
					alt=""
					image={weaponImage(copy)}
					preview={{
						image: weaponImage(copy),
						itemId: copy.itemId,
						name: copy.name,
						quality: copy.quality,
						wear: copy.wear,
					}}
					quality={copy.quality}
				/>
			</span>
		);
	}
	if (ownIcon) {
		return <Tf2ItemTile className="size-20" icon={ownIcon} />;
	}
	return (
		<span className="flex size-20 items-center justify-center rounded-[13px] border-2 border-border border-dashed">
			<SwordsIcon aria-hidden="true" className="size-6 text-muted-foreground" />
		</span>
	);
}

const TILE =
	"flex min-w-0 flex-col items-center gap-1 rounded-lg p-1.5 text-center";

/** One weapon slot. A button only when there is a kept weapon to pick. */
function WeaponTile({
	copy,
	kept,
	label,
	onPick,
	own,
}: {
	/** The kept weapon picked here, or null for the player's own. */
	copy: WeaponCopy | null;
	/** How many kept weapons fit this slot. */
	kept: number;
	label: string;
	onPick: () => void;
	own: ReturnType<typeof ownWeaponOf>;
}) {
	const name = copy?.name ?? own?.name ?? "Your TF2 weapon";
	const body: ReactNode = (
		<>
			<WeaponPicture copy={copy} ownIcon={own?.icon} />
			<span className="text-[11px] text-muted-foreground uppercase tracking-wide">
				{label}
			</span>
			<span
				className={cn(
					"line-clamp-2 w-full text-xs leading-tight",
					copy ? "font-medium" : "text-muted-foreground"
				)}
			>
				{name}
			</span>
			<WeaponWearLine
				className="w-full text-[11px] leading-tight"
				wear={copy?.wear}
			/>
			<span className="text-[11px] text-muted-foreground tabular-nums">
				{keptWords(kept)}
			</span>
		</>
	);
	if (kept === 0) {
		return <div className={TILE}>{body}</div>;
	}
	const says = [
		`${label}: ${copy ? `${copy.quality} ${name}` : name}`,
		copy?.wear ? wearText(copy.wear) : null,
		keptWords(kept),
	];
	return (
		<button
			aria-label={says.filter(Boolean).join(", ")}
			className={cn(
				TILE,
				"outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
			)}
			onClick={onPick}
			type="button"
		>
			{body}
		</button>
	);
}

/** A class, then its three weapon slots, for a player with kept weapons. */
function ClassWeapons({
	copies,
	pickedId,
	preset,
}: {
	copies: readonly WeaponCopy[];
	/** The copy picked for a class slot of this preset. */
	pickedId: (classType: number, slot: number) => string | null;
	preset: number;
}) {
	const [chosen, setChosen] = useState<WeaponClass | null>(null);
	const [picking, setPicking] = useState<number | null>(null);
	const pickerMounted = useOpenedOnce(picking !== null);
	const own = useOwnTf2Weapons();
	const save = useSetWeapon();

	// Opens on a class that has something to pick.
	const cls =
		chosen ??
		WEAPON_CLASSES.find((c) =>
			copies.some((copy) => copy.classType === c.classType)
		) ??
		WEAPON_CLASSES[0];
	const fitting = (slot: number) =>
		copies.filter((c) => c.classType === cls.classType && c.slot === slot);
	const pickedCopy = (slot: number) => {
		const id = pickedId(cls.classType, slot);
		return fitting(slot).find((c) => c.inventoryId === id) ?? null;
	};

	return (
		<>
			<ClassPicker
				at={cls.id}
				onPick={(id) =>
					setChosen(WEAPON_CLASSES.find((c) => c.id === id) ?? null)
				}
			/>
			<div className="grid grid-cols-3 gap-2">
				{LOADOUT_WEAPON_SLOTS.map(({ label, slot }) => (
					<WeaponTile
						copy={pickedCopy(slot)}
						kept={fitting(slot).length}
						key={slot}
						label={label}
						onPick={() => setPicking(slot)}
						own={ownWeaponOf(own.data, cls.id, slot)}
					/>
				))}
			</div>
			{pickerMounted ? (
				<WeaponPicker
					cls={cls}
					copies={picking === null ? [] : fitting(picking)}
					current={picking === null ? null : pickedCopy(picking)}
					onClose={() => setPicking(null)}
					onPick={(inventoryId) => {
						if (picking !== null) {
							save.mutate({
								classType: cls.classType,
								inventoryId,
								preset,
								slot: picking,
							});
						}
						setPicking(null);
					}}
					preset={preset}
					slot={picking}
				/>
			) : null}
		</>
	);
}

/** The Weapons part of a preset. */
export function WeaponLoadout({ preset }: { preset: number }) {
	const { data, error, isPending, refetch } = useWeaponLoadout();
	return (
		<section
			aria-labelledby="loadout-weapons"
			className="space-y-3 rounded-lg bg-tint p-3"
		>
			<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
				<h3
					className="font-medium text-muted-foreground text-xs uppercase tracking-wide"
					id="loadout-weapons"
				>
					Weapons
				</h3>
				<p className="text-muted-foreground text-xs">
					You get these on Titan MvM servers when you spawn or resupply.
				</p>
			</div>
			{isPending ? (
				<LoadingPart label="Loading weapons" loading>
					<div className="h-36 rounded-lg" {...SKULLET_BLOCK} />
				</LoadingPart>
			) : null}
			{error && !data ? (
				<QueryError
					error={error}
					onRetry={() => refetch()}
					title="Couldn't load your weapons"
				/>
			) : null}
			{data && data.copies.length > 0 ? (
				<ClassWeapons
					copies={data.copies}
					pickedId={(classType, slot) =>
						pickedIn(data, { classType, preset, slot })
					}
					preset={preset}
				/>
			) : null}
			{data && data.copies.length === 0 ? (
				<div className="space-y-1 text-sm">
					<p className="font-medium">You have no kept weapons yet.</p>
					<p className="text-muted-foreground">
						In MvM, a robot sometimes drops its weapon. Play the same class and
						press your pickup key (H by default) at the weapon to keep it. Then
						pick it here. Until then you use your own TF2 weapons.
					</p>
				</div>
			) : null}
		</section>
	);
}
