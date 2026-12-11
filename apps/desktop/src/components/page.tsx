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
				<h1 className="font-display text-[2rem] leading-none font-extrabold tracking-tight uppercase">
					{title}
				</h1>
				{description ? (
					<p className="text-muted-foreground mt-2 truncate text-sm">
						{description}
					</p>
				) : null}
			</div>
			{actions ? <div className="flex shrink-0 gap-2">{actions}</div> : null}
		</header>
	);
}

export function PageBody({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn("min-h-0 flex-1 overflow-y-auto px-8 pt-1 pb-8", className)}
		>
			{children}
		</div>
	);
}

/** A big figure over a small capital label, as on the website's front page. */
export function Stat({
	className,
	label,
	value,
}: {
	className?: string;
	label: string;
	value: ReactNode;
}) {
	return (
		<div className={cn("bg-card rounded-2xl px-5 py-4 max-lg:px-4", className)}>
			<div className="ln-figure font-display text-[1.625rem] font-extrabold whitespace-nowrap max-lg:text-[1.375rem]">
				{value}
			</div>
			<div className="text-muted-foreground mt-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase">
				{label}
			</div>
		</div>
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
