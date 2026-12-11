import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/** Dense number tile (label under a big tabular number). */
export function StatTile({
	label,
	value,
	hint,
	className,
}: {
	label: ReactNode;
	value: ReactNode;
	hint?: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("bg-card rounded-lg border px-3 py-2.5", className)}>
			<div className="text-lg font-semibold tracking-tight tabular-nums">
				{value}
			</div>
			<div className="text-muted-foreground truncate text-xs">{label}</div>
			{hint ? (
				<div className="text-muted-foreground mt-0.5 text-xs">{hint}</div>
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
}: {
	title: ReactNode;
	description?: ReactNode;
	children: ReactNode;
	actions?: ReactNode;
}) {
	return (
		<section className="space-y-2">
			<div className="flex items-end justify-between gap-2">
				<div>
					<h2 className="text-sm font-medium">{title}</h2>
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
