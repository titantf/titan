import type { FamilyPet } from "@hype/contracts/pets/breeding-api";
import { petGenderText } from "@hype/contracts/pets/gender";
import { petPicture } from "@hype/contracts/pets/picture";
import Link from "next/link";

import { itemHref } from "@/components/items/history/item-href";
import { qualityTextColor } from "@/lib/name-color";

import { PetPortrait } from "../pet-portrait";
import { SumPlace, type SumPlaceName } from "./pair-sum";

/** One parent of the egg that waits, with the way to its page. */
export function BredParent({
	pet,
	place,
}: {
	/** Absent for an egg whose parent is unknown. */
	pet: FamilyPet | undefined;
	place: SumPlaceName;
}) {
	if (!pet) {
		return null;
	}
	return (
		<SumPlace
			picture={
				<PetPortrait
					className="w-full rounded-xl bg-tint p-2"
					item={{ image: petPicture({ name: pet.speciesName }), name: "" }}
					pet={pet}
				/>
			}
			place={place}
		>
			<p className="break-words font-semibold text-sm leading-tight">
				<Link
					className="underline-offset-2 hover:underline"
					href={itemHref(pet.serial)}
				>
					{pet.name || pet.speciesName}
				</Link>
			</p>
			<p className="text-muted-foreground text-xs">
				{petGenderText(pet.gender)}
				<br />
				<span style={{ color: qualityTextColor(pet.rarity) }}>
					{pet.unusual ? "Unusual " : ""}
					{pet.rarity}
				</span>
			</p>
		</SumPlace>
	);
}
