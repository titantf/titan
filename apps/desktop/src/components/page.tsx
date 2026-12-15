import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "cn";
import type { ReactNode } from "react";

export function PageHeader({
	actions,
	description,
	title,
}: {
	actions?: ReactNode;
	description?: ReactNode;
	title: string;
}) {
	return (
		<header className="ln-header flex items-end justify-between gap-4 px-8 pt-8 pb-5">
			<div className="min-w-0">
				<h1 className="font-display font-extrabold text-[2rem] uppercase leading-none tracking-tight">
					{title}
				</h1>
				{description ? (
					<p className="mt-2 truncate text-muted-foreground text-sm">
						{description}
					</p>
				) : null}
			</div>
			{actions ? <div className="flex shrink-0 gap-2">{actions}</div> : null}
		</header>
	);
}

/**
 * The scrolling page area. It spans the whole width next to the sidebar;
 * pages split wide content into columns with container queries (`@5xl:`)
 * against this width, which also follows the sidebar's size. Classes on
 * PageBody itself match the app's <main> container (a container query never
 * matches the element it is on); classes inside it match PageBody.
 */
export function PageBody({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"@container min-h-0 flex-1 overflow-y-auto px-8 pt-1 pb-8",
				className
			)}
			data-slot="page-body"
		>
			{children}
		</div>
	);
}

const STAT_FIGURE =
	"ln-figure truncate whitespace-nowrap font-display font-extrabold text-[1.625rem] max-lg:text-[1.375rem]";
const STAT_LABEL =
	"mt-1.5 font-semibold text-[11px] text-muted-foreground uppercase tracking-[0.08em]";

/**
 * A big figure over a small capital label, as on the website's front page.
 * `full` is the exact value of a figure shown short ("$1.2M"): it is what a
 * screen reader hears, and it shows on hover or focus.
 */
export function Stat({
	className,
	full,
	label,
	value,
}: {
	className?: string;
	full?: string;
	label: string;
	value: ReactNode;
}) {
	const card = cn(
		"min-w-0 rounded-2xl bg-card px-5 py-4 max-lg:px-4",
		className
	);
	if (full === undefined || full === value) {
		return (
			<div className={card}>
				<div className={STAT_FIGURE}>{value}</div>
				<div className={STAT_LABEL}>{label}</div>
			</div>
		);
	}
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<div
						className={cn(
							card,
							"outline-none focus-visible:ring-2 focus-visible:ring-ring"
						)}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: the exact value shows on focus, as on hover.
						tabIndex={0}
					/>
				}
			>
				<div className={STAT_FIGURE}>
					<span aria-hidden="true">{value}</span>
					<span className="sr-only">{full}</span>
				</div>
				<div className={STAT_LABEL}>{label}</div>
			</TooltipTrigger>
			<TooltipContent>
				{label}: {full}
			</TooltipContent>
		</Tooltip>
	);
}

export function Dot({ tone }: { tone: "ok" | "warn" | "off" | "err" }) {
	return (
		<span
			aria-hidden
			className={cn(
				"inline-block size-2 shrink-0 rounded-full",
				tone === "ok" && "bg-success",
				tone === "warn" && "bg-warning",
				tone === "err" && "bg-destructive",
				tone === "off" && "bg-muted-foreground/40"
			)}
		/>
	);
}
