import { isLineId } from "@hype/contracts/balance/lists";
import { cn } from "@hype/ui/lib/utils";
import { CaptionsIcon } from "lucide-react";

import { Tf2ItemTile } from "@/components/items/tf2-item-tile";
import { weaponPicture } from "@/lib/balance/weapon-picture";

/**
 * The TF2 picture of a balance list's weapon, or the mark of a subtitle; its
 * name stands beside it.
 */
export function WeaponTile({
	className,
	id,
	priority,
}: {
	className?: string;
	/** The weapon's id in its list. */
	id: string;
	/** The large picture at the top of a page. */
	priority?: boolean;
}) {
	if (isLineId(id)) {
		return (
			<span
				aria-hidden
				className={cn(
					"grid size-11 shrink-0 place-items-center rounded-lg bg-tint text-muted-foreground",
					className
				)}
			>
				<CaptionsIcon className="size-1/2" />
			</span>
		);
	}
	return (
		<Tf2ItemTile
			className={cn("size-11 shrink-0 p-1", className)}
			priority={priority}
			{...weaponPicture(id)}
		/>
	);
}

/**
 * The same picture large and in warm light, as on TF2's loadout screen: the
 * dark metal of most weapons disappears on the site's dark cards (#1870).
 * `className` gives it a size.
 */
export function WeaponStage({
	className,
	id,
	priority,
}: {
	className?: string;
	id: string;
	/** The large picture at the top of a page. */
	priority?: boolean;
}) {
	return (
		<span
			aria-hidden
			className={cn(
				"flex min-w-0 items-center justify-center overflow-hidden bg-[#a8916a] bg-[radial-gradient(ellipse_at_50%_42%,#f0e6cf,#cdb991_48%,#8d7854)] p-3 text-[#3c3222]",
				className
			)}
		>
			<WeaponTile
				className="size-full rounded-none border-b-0 bg-none bg-transparent p-0 text-inherit [&>svg]:size-12"
				id={id}
				priority={priority}
			/>
		</span>
	);
}
