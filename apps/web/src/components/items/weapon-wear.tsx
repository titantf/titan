// The wear of a weapon kept in MvM (#1599): how much durability this copy has
// left, as TF2's wear name with the numbers, and as a bar. Used by the item
// tile, the hover card, the inspect window and the loadout. A weapon that
// never wears (a Legend's) and every other item have no wear: nothing shows.
//
// The bar takes the colour of the text around it, so it reads on the light
// and the dark site and on the hover card, which is always dark. Spans only:
// it also sits inside buttons.
import type { WeaponWear } from "@hype/contracts/weapon-wear";
import { cn } from "@hype/ui/lib/utils";

/** "Field-Tested, 212 of 400". */
export const wearText = (wear: WeaponWear): string =>
	`${wear.name}, ${wear.left} of ${wear.max}`;

/** The bar alone, as wide as its place. */
export function WearBar({
	className,
	wear,
}: {
	className?: string;
	wear: WeaponWear;
}) {
	return (
		// biome-ignore lint/a11y/useSemanticElements: <meter> looks different in every browser and cannot take the text's colour
		<span
			aria-label="Durability left"
			aria-valuemax={wear.max}
			aria-valuemin={0}
			aria-valuenow={wear.left}
			aria-valuetext={wearText(wear)}
			className={cn(
				"block h-1 w-full overflow-hidden rounded-full bg-current/25",
				className
			)}
			role="meter"
		>
			<span
				className="block h-full rounded-full bg-current"
				style={{ width: `${wear.percent}%` }}
			/>
		</span>
	);
}

/** The text with the bar under it, or nothing for an item without wear. */
export function WeaponWearLine({
	className,
	wear,
}: {
	className?: string;
	wear: WeaponWear | null | undefined;
}) {
	if (!wear) {
		return null;
	}
	return (
		<span className={cn("flex flex-col gap-1 tabular-nums", className)}>
			<span>{wearText(wear)}</span>
			<WearBar wear={wear} />
		</span>
	);
}
