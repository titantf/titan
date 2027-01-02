import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { petCopyPicture } from "@hype/contracts/pets/picture";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import { cn } from "@hype/ui/lib/utils";

import { ItemPicture } from "@/components/items/item-picture";
import { PaintTint } from "@/components/items/paint-tint";
import type { SiteItem } from "@/components/items/preview/preview-from";
import { UnusualBehind } from "@/components/items/unusual-look";

import { PET_SIZE_BIGGEST } from "./hatch-moment";
import { petEffectView } from "./pet-model";

/** What the game shows of a pet. */
type PortraitPet = Pick<
	PetCopyView,
	"colour" | "effect" | "size" | "skin" | "species" | "speciesName"
> & { unusual?: UnusualEffectView | null };

/**
 * A pet as the game shows it (#1997, #6996): in its own skin, colour and size,
 * with its effect behind it. The biggest pet there is fills the box.
 */
export function PetPortrait({
	className,
	item,
	pet,
}: {
	className?: string;
	item: SiteItem;
	pet: PortraitPet;
}) {
	const picture = (
		<ItemPicture
			className="size-full object-contain"
			// The tint goes around the picture here.
			item={{ ...item, image: petCopyPicture(pet), pet: null }}
			preview={false}
			priority
			size={192}
		/>
	);
	return (
		<span
			className={cn(
				"relative isolate grid aspect-square place-items-center",
				className
			)}
		>
			<UnusualBehind unusual={petEffectView(pet, pet.unusual)} />
			<span
				className="block aspect-square"
				style={{ width: `${(100 * pet.size) / PET_SIZE_BIGGEST}%` }}
			>
				{pet.colour ? (
					<PaintTint spec={pet.colour}>{picture}</PaintTint>
				) : (
					picture
				)}
			</span>
		</span>
	);
}
