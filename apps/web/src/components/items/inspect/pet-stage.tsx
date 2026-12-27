"use client";

// A pet in the item viewer (#2037): its own model in its skin and tint, at its
// own size, with the effect it has. It stands on the same stage as a mini hat.
import { DEFAULT_ASSET_BASE } from "@hype/tf-stage";

import { LOST_FX_BASE } from "@/components/commerce/plus-lost";
import type { PetLook } from "@/components/pets/pet-kind-look";
import { PET_EFFECT_IDS, petModelOf } from "@/components/pets/pet-model";
import { WornStageScene } from "@/components/worn-look/worn-look-stage";

import { useStageFailed } from "./stage-control";
import "@/tf2-scene.css";

export function PetStage({
	name,
	pet,
	unusual,
}: {
	name: string;
	/** Null for a species the site does not know. */
	pet: PetLook | null;
	/** The effect of an Unusual pet, in place of its small one. */
	unusual: number | undefined;
}) {
	const file = petModelOf(pet);
	useStageFailed(!file);
	if (!(pet && file)) {
		return null;
	}
	const effect = unusual ?? PET_EFFECT_IDS[pet.effect];
	return (
		<figure aria-label={name} className="tf2-skin-stage">
			<WornStageScene
				fill
				label={`${name}, drag to turn`}
				models={{
					bodygroups: {},
					effect: effect ? { base: LOST_FX_BASE, id: effect } : undefined,
					items: [],
					pet: {
						scale: pet.size / 100,
						skin: pet.skin,
						wash: pet.colour || undefined,
					},
					player: `${DEFAULT_ASSET_BASE}/${file}`,
					team: "blu",
				}}
				turn="spin"
			/>
		</figure>
	);
}
