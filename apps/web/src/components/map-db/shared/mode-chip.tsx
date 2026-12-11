import type { MapMode } from "@hype/contracts/maps";
import { cn } from "@hype/ui/lib/utils";

import { MODE_LABEL, modeChip } from "../mode-meta";

/**
 * The map's mode as a small chip: one quiet fill for every mode (the colour
 * of a map comes from its pictures). `onMedia` sits it on a picture.
 * Shows the short name ("KOTH"), reads the full one ("King of the Hill").
 */
export function ModeChip({
	mode,
	onMedia = false,
	className,
}: {
	mode: MapMode;
	onMedia?: boolean;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] leading-none font-semibold tracking-wide uppercase",
				onMedia
					? "bg-background/90 text-foreground shadow-sm"
					: "bg-muted text-muted-foreground",
				className
			)}
			title={MODE_LABEL[mode]}
		>
			<span aria-hidden="true">{modeChip(mode)}</span>
			<span className="sr-only">{MODE_LABEL[mode]}</span>
		</span>
	);
}
