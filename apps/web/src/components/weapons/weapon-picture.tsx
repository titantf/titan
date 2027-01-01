import { cn } from "@hype/ui/lib/utils";

import { WeaponStage } from "@/components/balance/weapon-tile";

/**
 * TF2's picture of a weapon in the Weapondex (#4586), on the same warm light as
 * on the balance pages. It fills its box; `className` gives that a size.
 */
export function WeaponPicture({
	className,
	id,
	name,
	priority,
}: {
	className?: string;
	/** TF2's number of the weapon. */
	id: number;
	name: string;
	/** The large picture at the top of a page. */
	priority?: boolean;
}) {
	return (
		<span
			aria-label={name}
			className={cn("block size-full overflow-hidden rounded-lg", className)}
			role="img"
		>
			<WeaponStage className="size-full" id={String(id)} priority={priority} />
		</span>
	);
}
