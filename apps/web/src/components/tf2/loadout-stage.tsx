// A TF2 loadout laid out as the game's own loadout screen (#7054): the merc in
// the middle, his weapons from top to bottom on the left, his cosmetics on the
// right. Both sides are always as wide as each other, so he stays in the middle
// when one of them has more slots. They lie over the merc's own backdrop, which
// fills the whole box; where there is no slot, a press goes to what is behind.
// The cards of saved loadouts, the builder and the loadout page all use it.

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/** What stands on each side of the merc, top to bottom. */
export interface StageSides {
	/** On the right. */
	cosmetics: ReactNode;
	/** On the left. */
	weapons: ReactNode;
}

const SIDE =
	"pointer-events-none relative z-2 row-start-1 min-w-0 self-start *:min-w-0";

export function LoadoutStage({
	children,
	className,
	cosmetics,
	cosmeticsClassName,
	side,
	weapons,
	weaponsClassName,
}: StageSides & {
	/** The merc on his backdrop; left out where he is drawn behind all this. */
	children?: ReactNode;
	className?: string;
	cosmeticsClassName?: string;
	/** How wide each side is, as CSS. */
	side: string;
	weaponsClassName?: string;
}) {
	return (
		<div
			className={cn("grid min-w-0", className)}
			style={{ gridTemplateColumns: `${side} minmax(0,1fr) ${side}` }}
		>
			{children ? (
				<div className="col-span-full row-start-1 min-w-0">{children}</div>
			) : null}
			<div
				className={cn(SIDE, "col-start-1", weaponsClassName)}
				data-loadout-side="weapons"
			>
				{weapons}
			</div>
			<div
				className={cn(SIDE, "col-start-3", cosmeticsClassName)}
				data-loadout-side="cosmetics"
			>
				{cosmetics}
			</div>
		</div>
	);
}
