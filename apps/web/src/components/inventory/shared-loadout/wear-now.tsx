"use client";

// Wear on a shared loadout, signed in (#2031). A chunk of its own: it brings
// the player's presets and kept weapons, which a visitor has no use for.

import { WEAPON_CLASSES } from "@hype/contracts/weapon-loadout";

import { QueryError } from "@/components/site/query-state";
import { usePresetLoadouts } from "@/components/tf2/loadouts/use-preset-loadouts";

import { useWear } from "../saved-loadouts/use-wear";
import { isWorn, WearButton } from "../saved-loadouts/wear-button";
import {
	type WornRow,
	wearChange,
	wornOn,
} from "../saved-loadouts/wear-change";
import { useLoadout } from "../use-loadout";
import { useWeaponLoadout } from "../use-weapon-loadout";

export interface WearProps {
	/** In place of "Wear". */
	label?: string;
	/** The viewer's own loadout: worn itself, not a copy of it. */
	mine?: boolean;
	name: string;
	/** One loadout, or one per class. Empty while the items load. */
	rows: readonly WornRow[];
	variant?: "default" | "secondary";
}

function WearOn({
	label,
	mine = false,
	name,
	preset,
	rows,
	variant,
}: WearProps & { preset: number }) {
	const weapons = useWeaponLoadout();
	const worn = usePresetLoadouts(preset);
	const wear = useWear(preset);
	const failed = [weapons, worn].find(({ isError }) => isError);
	if (failed) {
		return (
			<QueryError
				error={failed.error}
				onRetry={() => failed.refetch()}
				title="What you wear didn't load"
			/>
		);
	}
	const { data: kept } = weapons;
	const { data: now } = worn;
	const ready = kept !== undefined && now !== undefined && rows.length > 0;
	return (
		<WearButton
			disabled={!ready}
			label={label}
			name={name}
			on={
				ready &&
				rows.every((row) => isWorn(wornOn(now, row.payload.class), row, mine))
			}
			onWear={() => {
				if (kept) {
					wear(
						rows.flatMap((row) => {
							const cls = WEAPON_CLASSES.find(
								({ id }) => id === row.payload.class
							);
							return cls ? wearChange({ cls, kept, mine, preset, row }) : [];
						})
					);
				}
			}}
			variant={variant}
		/>
	);
}

/** On the preset in use, because that is the one the player walks in with. */
export function WearNow(props: WearProps) {
	const { data, error, isLoadingError, refetch } = useLoadout();
	if (isLoadingError) {
		return (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Your presets didn't load"
			/>
		);
	}
	return data ? (
		<WearOn {...props} preset={data.activePreset} />
	) : (
		<WearButton
			disabled
			label={props.label}
			name={props.name}
			on={false}
			onWear={() => undefined}
			variant={props.variant}
		/>
	);
}
