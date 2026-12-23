import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { StatGlyph, type StatGlyphName } from "@/components/stats/stat-glyphs";
import {
	STAT_INK,
	type StatTone,
	toneStyle,
} from "@/components/stats/stat-icon";

/**
 * Dense number tile (label under a big tabular number). `icon` puts the
 * stat's glyph before the number (#1204), in the section's tone.
 */
export function StatTile({
	label,
	value,
	hint,
	icon,
	className,
}: {
	label: ReactNode;
	value: ReactNode;
	hint?: ReactNode;
	icon?: StatGlyphName;
	className?: string;
}) {
	return (
		<div className={cn("rounded-lg bg-card px-3 py-2.5", className)}>
			<div className="flex items-center gap-2 font-semibold text-lg tabular-nums tracking-tight">
				{icon ? (
					<span className={cn("inline-flex", STAT_INK)}>
						<StatGlyph className="size-[18px]" name={icon} />
					</span>
				) : null}
				<span className="min-w-0 truncate">{value}</span>
			</div>
			<div className="truncate text-muted-foreground text-xs">{label}</div>
			{hint ? (
				<div className="mt-0.5 text-muted-foreground text-xs">{hint}</div>
			) : null}
		</div>
	);
}

export function StatGrid({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6",
				className
			)}
		>
			{children}
		</div>
	);
}

export function Section({
	title,
	description,
	children,
	actions,
	tone,
}: {
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	actions?: ReactNode;
	/** The colour of the tiles' icons. */
	tone?: StatTone;
}) {
	return (
		<section className="space-y-2" style={tone ? toneStyle(tone) : undefined}>
			<div className="flex items-end justify-between gap-2">
				<div>
					<h2 className="font-medium text-sm">{title}</h2>
					{description ? (
						<p className="text-muted-foreground text-xs">{description}</p>
					) : null}
				</div>
				{actions}
			</div>
			{children}
		</section>
	);
}
