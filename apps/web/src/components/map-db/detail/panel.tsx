import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * One block of the map page: a filled card with a small display-face heading.
 * No outlines; space and the fill set it apart.
 */
export function Panel({
	id,
	title,
	aside,
	children,
	className,
	flush = false,
}: {
	/** Heading id, so the section is announced by its title. */
	id: string;
	title: ReactNode;
	aside?: ReactNode;
	children: ReactNode;
	className?: string;
	/** Content runs to the card's sides (tables); the heading keeps its inset. */
	flush?: boolean;
}) {
	return (
		<section
			aria-labelledby={id}
			className={cn(
				"min-w-0 rounded-xl bg-card",
				flush ? "py-4 sm:py-5" : "p-4 sm:p-5",
				className
			)}
		>
			<div
				className={cn(
					"mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1",
					flush && "px-4 sm:px-5"
				)}
			>
				<h2
					className="font-display font-extrabold text-[15px] uppercase tracking-wide"
					id={id}
				>
					{title}
				</h2>
				{aside ? (
					<div className="text-muted-foreground text-xs">{aside}</div>
				) : null}
			</div>
			{children}
		</section>
	);
}

/** The quiet message a panel shows when it has nothing to draw yet. */
export function PanelEmpty({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<p
			className={cn(
				"rounded-lg bg-muted/60 px-4 py-8 text-center text-muted-foreground text-sm",
				className
			)}
		>
			{children}
		</p>
	);
}

/** A big figure with its label under it, for the numbers row. */
export function Figure({
	value,
	label,
	detail,
	className,
}: {
	value: ReactNode;
	label: string;
	detail?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex min-w-0 flex-col rounded-lg bg-muted/50 px-3 py-3 sm:px-4",
				className
			)}
		>
			<dt className="order-2 mt-1.5 text-muted-foreground text-xs">{label}</dt>
			<dd className="order-1 truncate font-display font-extrabold text-2xl tabular-nums leading-none sm:text-[1.75rem]">
				{value}
			</dd>
			{detail ? (
				<dd className="order-3 mt-0.5 text-muted-foreground text-xs">
					{detail}
				</dd>
			) : null}
		</div>
	);
}
