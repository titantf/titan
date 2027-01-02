// A TF2 loadout laid out as the game's own loadout screen (#7054): the merc in
// the middle, his weapons from top to bottom on the left, his cosmetics on the
// right. Both sides are always as wide as each other, so he stays in the middle
// when one of them has more slots. They lie over the merc's own backdrop, which
// fills the whole box; where there is no slot, a press goes to what is behind.

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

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
}: {
	/** The merc on his backdrop. */
	children: ReactNode;
	className?: string;
	/** The right side, top to bottom. */
	cosmetics: ReactNode;
	cosmeticsClassName?: string;
	/** How wide each side is, as CSS. */
	side: string;
	/** The left side, top to bottom. */
	weapons: ReactNode;
	weaponsClassName?: string;
}) {
	return (
		<div
			className={cn("grid min-w-0", className)}
			style={{ gridTemplateColumns: `${side} minmax(0,1fr) ${side}` }}
		>
			<div className="col-span-full row-start-1 min-w-0">{children}</div>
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
