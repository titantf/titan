// The end of the sum (#2890): an egg with a question mark, and once there is a
// pair, the pets that can be in it.
import type { PetBreedingOddsResponse } from "@hype/contracts/pets/breeding-api";
import { SHOP_EGG_IMAGE } from "@hype/contracts/pets/eggs";
import { petPicture } from "@hype/contracts/pets/picture";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { formatChance } from "@/components/inventory/chest-contents";
import { ItemPicture } from "@/components/items/item-picture";

import { SumPlace } from "./pair-sum";

const BOX =
	"relative grid aspect-square w-full place-items-center overflow-hidden rounded-xl bg-tint p-2";

/** The egg, with a question mark on it until it lies in the nest. */
export function EggPlace({
	asked = false,
	children,
}: {
	asked?: boolean;
	children: ReactNode;
}) {
	return (
		<SumPlace
			picture={
				<span className={BOX}>
					<ItemPicture
						alt=""
						className={cn("size-full object-contain", asked && "opacity-35")}
						item={{ image: SHOP_EGG_IMAGE, name: "Pet egg" }}
						preview={false}
						priority
						size={192}
					/>
					{asked ? (
						<span
							aria-hidden="true"
							className="absolute font-bold text-5xl sm:text-7xl"
						>
							?
						</span>
					) : null}
				</span>
			}
			place="young"
		>
			{children}
		</SumPlace>
	);
}

/** Every species the young can be, with its chance under it. */
export function YoungPlace({
	species,
}: {
	species: PetBreedingOddsResponse["species"] | undefined;
}) {
	if (!species) {
		return (
			<EggPlace asked>
				<p className="font-semibold text-sm leading-tight">Their young</p>
			</EggPlace>
		);
	}
	return (
		<SumPlace
			picture={
				<span className={cn(BOX, species.length > 1 && "grid-cols-2 gap-1")}>
					{species.map(({ id, name }) => (
						<ItemPicture
							alt=""
							className="w-full object-contain"
							item={{ image: petPicture({ name }), name }}
							key={id}
							preview={false}
							priority
							size={192}
						/>
					))}
					<span
						aria-hidden="true"
						className="absolute top-1 right-2 font-bold text-lg text-muted-foreground sm:text-2xl"
					>
						?
					</span>
				</span>
			}
			place="young"
		>
			<ul className="space-y-1">
				{species.map(({ chancePct, id, name }) => (
					<li className="text-sm leading-tight" key={id}>
						<span className="break-words font-semibold">{name}</span>{" "}
						<span className="text-muted-foreground text-xs tabular-nums">
							{formatChance(chancePct)}
						</span>
					</li>
				))}
			</ul>
		</SumPlace>
	);
}
