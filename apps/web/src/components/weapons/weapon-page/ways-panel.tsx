import type { WeaponDexPage } from "@hype/contracts/weapons/dex";

import { chestLabel } from "@/components/inventory/chest-label";
import { PANEL, PANEL_TITLE } from "@/components/item-catalog/panel";
import { HowToGetList } from "@/components/items/ways/how-to-get-list";

import { DEX_TIERS, TIER_NAMES } from "../weapondex/dex-list";
import { type ChanceRow, ChanceTable } from "./chance-table";
import { weaponWays } from "./weapon-ways";
import { chanceText, MODE_NAMES, tierCells } from "./weapon-words";

/** The share of each tier, one row for each place it comes from. */
const tierRows = ({ chests, find, mvm }: WeaponDexPage): ChanceRow[] => [
	...(find
		? [{ cells: tierCells(find.tiers), label: "Found while playing" }]
		: []),
	...chests.map((chest) => ({
		cells: tierCells(chest.tiers),
		label: chestLabel(chest),
	})),
	...mvm.map(({ mode, tiers }) => ({
		cells: tierCells(tiers),
		label: `Robots, ${MODE_NAMES[mode]}`,
	})),
];

/** Every way to get it with its chance, and the tier it then comes in. */
export function WaysPanel({ weapon }: { weapon: WeaponDexPage }) {
	const { mvm, name, obtainable } = weapon;
	if (!obtainable) {
		return null;
	}
	const rows = tierRows(weapon);
	return (
		<section aria-labelledby="weapon-ways" className={PANEL}>
			<h2 className={PANEL_TITLE} id="weapon-ways">
				How to get it
			</h2>
			<HowToGetList name={name} status="now" ways={weaponWays(weapon)} />
			<p className="mt-3 text-muted-foreground text-xs">
				Themed chests hold no weapons.
			</p>
			{mvm.length > 0 ? (
				<>
					<h3 className="mt-5 font-semibold text-sm">
						Drop chance from robots
					</h3>
					<ChanceTable
						caption="Drop chance from robots by kind of game"
						columns={["Robot", "Giant robot"]}
						first="Game"
						rows={mvm.map(({ chancePct, giantChancePct, mode }) => ({
							cells: [chanceText(chancePct), chanceText(giantChancePct)],
							label: MODE_NAMES[mode],
						}))}
					/>
					<p className="mt-2 text-muted-foreground text-xs">
						For each robot that fights with it. The copy has the stats it had on
						the robot.
					</p>
				</>
			) : null}
			{rows.length > 0 ? (
				<>
					<h3 className="mt-5 font-semibold text-sm">Which tier you get</h3>
					<ChanceTable
						caption="Chance of each tier by where the weapon comes from"
						columns={DEX_TIERS.map((tier) => TIER_NAMES[tier])}
						first="From"
						rows={rows}
					/>
				</>
			) : null}
		</section>
	);
}
