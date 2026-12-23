"use client";

// The killstreak of a weapon in the builder, which comes with a loadout
// fetched from Steam: its tier and sheen by name, and a way to take it off.

import { KILLSTREAK_SHEENS } from "@hype/contracts/player-setting-types";
import {
	KILLSTREAK_NAMES,
	KILLSTREAK_TIERS,
} from "@hype/contracts/tf2-trading/item-spec";
import { Button } from "@hype/ui/components/button";

import type { KitItem } from "./loadout-kit";

/** "Professional Killstreak, Hot Rod sheen"; empty for a weapon without one. */
export function killstreakText({
	killstreak,
	sheen,
}: Pick<KitItem, "killstreak" | "sheen">): string {
	const tier = KILLSTREAK_TIERS.find((id) => id === killstreak) ?? 0;
	const name = KILLSTREAK_NAMES[tier];
	const shine = sheen ? KILLSTREAK_SHEENS[sheen] : undefined;
	return name && shine ? `${name}, ${shine} sheen` : name;
}

export function KillstreakLine({
	onChange,
	pick,
}: {
	onChange: (next: KitItem) => void;
	pick: KitItem;
}) {
	const text = killstreakText(pick);
	if (!text) {
		return null;
	}
	const { killstreak: _killstreak, sheen: _sheen, ...bare } = pick;
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
			<span>{text}</span>
			<Button
				aria-label="Remove the killstreak"
				onClick={() => onChange(bare)}
				size="sm"
				variant="secondary"
			>
				Remove
			</Button>
		</div>
	);
}
