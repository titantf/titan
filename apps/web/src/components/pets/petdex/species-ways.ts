// Every way to get a pet of one species (#3608), as lines of "How to get it".
// Server only: it reads the list of species.
import type { CatalogWay } from "@hype/contracts/item-catalog-schemas";
import { PET_EGG_POOLS, SHOP_EGG_POOL } from "@hype/contracts/pets/egg-pools";
import { petEggName } from "@hype/contracts/pets/eggs";
import type { PetSpecies } from "@hype/contracts/pets/species";

import { eggsOf } from "./dex-cards";

/** The page of every egg, by its name. */
const eggHref = (name: string) => `/items?q=${encodeURIComponent(name)}`;

const way = (
	line: Pick<CatalogWay, "detail" | "href" | "label" | "source"> &
		Partial<CatalogWay>
): CatalogWay => ({ chance: null, price: null, state: "now", ...line });

/** An egg gives each of its species with the same chance. */
const chanceIn = ({ species }: { species: readonly PetSpecies[] }) =>
	100 / species.length;

/** The eggs that can give it, the plainest first, the shop's, and breeding. */
export const speciesWays = (species: PetSpecies): CatalogWay[] => [
	...eggsOf(species).map((key) => {
		const label = petEggName(key);
		return way({
			chance: chanceIn(PET_EGG_POOLS[key]),
			detail: "Found while playing",
			href: eggHref(label),
			label,
			source: "drop",
		});
	}),
	way({
		chance: chanceIn(SHOP_EGG_POOL),
		detail: "Shop, or every 31 days with Titan+",
		href: "/shop?q=Pet+Egg",
		label: "Pet Egg",
		source: "shop",
	}),
	way({
		detail: "Feed one that turns up on a game server",
		href: "/docs/economy/pets#stray-pets",
		label: "Stray pet",
		source: "drop",
	}),
	way({
		detail: "The young of two pets, when one of them is this species",
		href: "/pets/breeding",
		label: "Pet breeding",
		source: "reward",
	}),
];
