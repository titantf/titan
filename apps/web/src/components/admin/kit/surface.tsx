import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";

/**
 * One staff console page: the site's page container, display title, optional
 * count chip and actions. No page sets its own width. Sections are separated by fills and space, never by lines.
 */
export function StaffPage({
	title,
	description,
	actions,
	badge,
	children,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	badge?: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<PageContainer className={className}>
			<PageHeader
				actions={actions}
				badge={badge}
				description={description}
				title={title}
			/>
			<div className="space-y-5">{children}</div>
		</PageContainer>
	);
}

/** A filled block. `flush` drops the padding (for tables and lists that reach the edge). */
export function Panel({
	children,
	className,
	flush = false,
	...props
}: {
	children: ReactNode;
	className?: string;
	flush?: boolean;
} & React.ComponentProps<"section">) {
	return (
		<section
			className={cn(
				"rounded-xl bg-card",
				flush ? "overflow-hidden" : "p-4 md:p-5",
				className
			)}
			{...props}
		>
			{children}
		</section>
	);
}

/** Title row of a panel or a page section. */
export function PanelTitle({
	title,
	hint,
	actions,
	icon: Icon,
	className,
}: {
	title: ReactNode;
	hint?: ReactNode;
	actions?: ReactNode;
	icon?: LucideIcon;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex flex-wrap items-center justify-between gap-x-3 gap-y-2",
				className
			)}
		>
			<div className="flex min-w-0 items-center gap-3">
				{Icon ? (
					<span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/15 text-brand-text">
						<Icon aria-hidden className="size-[18px]" />
					</span>
				) : null}
				<div className="min-w-0">
					<h2 className="font-semibold text-base leading-tight">{title}</h2>
					{hint ? (
						<p className="text-muted-foreground text-sm">{hint}</p>
					) : null}
				</div>
			</div>
			{actions ? (
				<div className="flex flex-wrap items-center gap-2">{actions}</div>
			) : null}
		</div>
	);
}

/** A big number with its label: the console's counters. */
export function StatTile({
	label,
	value,
	hint,
	tone = "plain",
	className,
}: {
	label: ReactNode;
	value: ReactNode;
	hint?: ReactNode;
	tone?: "plain" | "attention" | "good";
	className?: string;
}) {
	return (
		<div
			className={cn(
				"rounded-xl p-4",
				tone === "plain" && "bg-card",
				tone === "attention" && "bg-warning/15",
				tone === "good" && "bg-success/12",
				className
			)}
		>
			<div className="text-muted-foreground text-sm">{label}</div>
			<div
				className={cn(
					"mt-1 font-display font-extrabold text-3xl tabular-nums leading-none",
					tone === "attention" && "text-warning"
				)}
			>
				{value}
			</div>
			{hint ? (
				<div className="mt-1.5 text-muted-foreground text-xs">{hint}</div>
			) : null}
		</div>
	);
}

/** Nothing to show: icon, one plain sentence, optional action. No dashed frame. */
export function EmptyState({
	icon: Icon,
	title,
	hint,
	action,
	className,
}: {
	icon?: LucideIcon;
	title: ReactNode;
	hint?: ReactNode;
	action?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex flex-col items-center gap-2 rounded-xl bg-card px-6 py-12 text-center",
				className
			)}
		>
			{Icon ? (
				<span className="mb-1 flex size-11 items-center justify-center rounded-full bg-tint text-muted-foreground">
					<Icon aria-hidden className="size-5" />
				</span>
			) : null}
			<p className="font-semibold">{title}</p>
			{hint ? (
				<p className="max-w-sm text-balance text-muted-foreground text-sm">
					{hint}
				</p>
			) : null}
			{action ? <div className="mt-2">{action}</div> : null}
		</div>
	);
}
