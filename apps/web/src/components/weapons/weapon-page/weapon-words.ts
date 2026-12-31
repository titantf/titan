// The words and numbers of the page of one weapon (#4586).
import type {
	WeaponMvmMode,
	WeaponRobot,
	WeaponTierChance,
} from "@hype/contracts/weapons/dex";

import type { CatalogState } from "@/components/tf2/use-catalog";

import { DEX_TIERS } from "../weapondex/dex-list";

export const MODE_NAMES: Readonly<Record<WeaponMvmMode, string>> = {
	australium: "Australium",
	cursed: "Cursed",
	normal: "Normal",
	overclocked: "Overclocked",
};

/** Under a weapon's picture: why it does not stand there in 3D. */
export function noStageText(state: CatalogState["state"]): string {
	switch (state) {
		case "loading":
			return "Loading the 3D view";
		case "failed":
			return "Couldn't load the 3D view. Reload the page to try again.";
		default:
			return "This weapon can't be shown in 3D.";
	}
}

const PLAIN = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const SMALL = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 2 });

/** "12.5%", "0.34%", "0.0021%": a small chance never reads as 0%. */
export const chanceText = (percent: number): string =>
	`${(percent < 1 ? SMALL : PLAIN).format(percent)}%`;

/** The chance of each tier, in the order of `DEX_TIERS`; a dash for none. */
export const tierCells = (tiers: readonly WeaponTierChance[]): string[] =>
	DEX_TIERS.map((tier) => {
		const share = tiers.find((one) => one.tier === tier)?.chancePct ?? 0;
		return share > 0 ? chanceText(share) : "-";
	});

const ONE_WAVE = /^\d+$/;

/** "Wave 3", "Waves 1-3, 5". */
export const wavesText = (waves: string): string =>
	`${ONE_WAVE.test(waves) ? "Wave" : "Waves"} ${waves}`;

/** Why this robot never drops it; null for one that can. */
export function noDropText({
	noDrop,
	use,
}: Pick<WeaponRobot, "noDrop" | "use">): string | null {
	switch (noDrop) {
		case null:
			return null;
		case "buster":
			return "Never drops it: Sentry Busters drop nothing.";
		case "weapon":
			return "Never drops it: players can't own this weapon.";
		default:
			return use === "later"
				? "Never drops it: it only gets this weapon later in the wave."
				: "Never drops it: it fights with another weapon.";
	}
}
