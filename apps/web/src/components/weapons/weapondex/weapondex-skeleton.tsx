import type { WeaponDexCard } from "@hype/contracts/weapons/dex";

import { SPECIES_GRID } from "@/components/pets/petdex/species-card";
import { SampleSkeleton } from "@/components/site/skullet";

import { WeaponCard } from "./weapon-card";

/** Layout samples, which never show. */
const SAMPLES: readonly WeaponDexCard[] = [
	"Scattergun",
	"Rocket Launcher",
	"Flame Thrower",
	"Grenade Launcher",
	"Minigun",
	"Medi Gun",
].map((name, index) => ({
	id: index + 13,
	name,
	obtainable: true,
	places: [{ cls: "soldier", slot: "primary" }],
	robots: { custom: 0, maps: 1, missions: 12, robots: 12 },
	slug: "sample",
	sources: ["finds", "robots"],
	tiers: ["base"],
}));

/** The cards of the Weapondex while they load. */
export function WeapondexSkeleton() {
	return (
		<SampleSkeleton id="weapondex" label="Loading the Weapondex">
			<ul className={SPECIES_GRID}>
				{SAMPLES.map((weapon) => (
					<li className="flex" key={weapon.id}>
						<WeaponCard weapon={weapon} />
					</li>
				))}
			</ul>
		</SampleSkeleton>
	);
}
