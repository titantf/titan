"use client";

// TF2's paint cans for the cosmetic in the open slot: one swatch a can,
// and a bare one to take the paint off.

import { cn } from "@hype/ui/lib/utils";
import { BanIcon } from "lucide-react";

import { PAINTS, paintCss } from "./paints";

const SWATCH =
	"size-8 shrink-0 rounded-full outline-none ring-offset-2 ring-offset-background transition-transform hover:scale-110 focus-visible:ring-3 focus-visible:ring-ring aria-pressed:ring-3 aria-pressed:ring-foreground";

export function PaintRow({
	className,
	onPaint,
	paint,
}: {
	className?: string;
	onPaint: (paint: number | undefined) => void;
	paint: number | undefined;
}) {
	const can = PAINTS.find((entry) => entry.color === paint);
	return (
		<section aria-label="Paint" className={cn("min-w-0", className)}>
			<p className="mb-2 text-sm">
				<span className="font-medium">Paint</span>
				<span className="text-muted-foreground ml-2">
					{can?.name ?? "Not painted"}
				</span>
			</p>
			<div className="flex flex-wrap gap-2">
				<button
					aria-label="No paint"
					aria-pressed={paint === undefined}
					className={cn(
						SWATCH,
						"bg-muted text-muted-foreground flex items-center justify-center"
					)}
					onClick={() => onPaint(undefined)}
					title="No paint"
					type="button"
				>
					<BanIcon aria-hidden className="size-4" />
				</button>
				{PAINTS.map((entry) => (
					<button
						aria-label={entry.name}
						aria-pressed={entry.color === paint}
						className={SWATCH}
						key={entry.color}
						onClick={() => onPaint(entry.color)}
						style={{ backgroundColor: paintCss(entry.color) }}
						title={entry.name}
						type="button"
					/>
				))}
			</div>
		</section>
	);
}
