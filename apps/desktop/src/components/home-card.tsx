import { Button } from "@hype/ui/components/button";
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

/** One Home card: a bold capital title, an optional action, its content. */
export function HomeCard({
	action,
	children,
	className,
	title,
}: {
	action?: ReactNode;
	children: ReactNode;
	className?: string;
	title: string;
}) {
	return (
		<section
			aria-label={title}
			className={cn(
				"@container flex min-w-0 flex-col gap-3 rounded-3xl bg-card p-5",
				className
			)}
		>
			<div className="flex min-h-8 items-center gap-3">
				<h2 className="font-display font-extrabold text-[15px] uppercase tracking-normal">
					{title}
				</h2>
				{action ? (
					<div className="ml-auto flex items-center gap-2">{action}</div>
				) : null}
			</div>
			{children}
		</section>
	);
}

/** The card's way to its full page: "All servers ›". */
export function OpenPage({
	label,
	onClick,
}: {
	label: string;
	onClick: () => void;
}) {
	return (
		<Button
			className="h-8 rounded-full px-2 font-semibold text-muted-foreground text-xs hover:text-foreground"
			onClick={onClick}
			variant="ghost"
		>
			{label}
			<ChevronRightIcon data-icon="inline-end" />
		</Button>
	);
}

/** A big number over its label. */
export function Figure({
	label,
	strong = false,
	value,
}: {
	label: string;
	strong?: boolean;
	value: ReactNode;
}) {
	return (
		<div className="flex min-w-0 flex-col-reverse">
			<dt className="mt-0.5 text-muted-foreground text-sm">{label}</dt>
			<dd
				className={cn(
					"ln-figure truncate font-display font-extrabold text-[1.6rem] leading-none",
					strong && "text-brand-text"
				)}
			>
				{value}
			</dd>
		</div>
	);
}
