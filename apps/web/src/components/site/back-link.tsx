import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The "back to the parent page" link above a page title. One look on every
 * page: the arrow sits in a small round chip lined up with the title's left
 * edge, the label in medium weight, and the whole row lights up as a pill on
 * hover. It is a block of its own, so the page starts exactly at the page top.
 * It keeps 8px under it so the hover pill clears the title; a page may set
 * its own (`mb-3`, `mb-4`).
 */
export function BackLink<T extends string>({
	href,
	children,
	className,
}: {
	href: Route<T>;
	children: ReactNode;
	className?: string;
}) {
	return (
		<Link
			className={cn(
				"group/back text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:ring-ring mb-2 -ml-1 flex w-fit max-w-full items-center gap-2 rounded-full py-1 pr-3 pl-1 text-sm font-medium transition-colors outline-none focus-visible:ring-2",
				className
			)}
			href={href}
		>
			<span
				aria-hidden="true"
				className="bg-foreground/8 text-foreground group-hover/back:bg-foreground/14 grid size-6 shrink-0 place-items-center rounded-full transition-[background-color,translate] motion-safe:group-hover/back:-translate-x-0.5"
			>
				<ArrowLeftIcon className="size-3.5" strokeWidth={2.25} />
			</span>
			<span className="truncate">{children}</span>
		</Link>
	);
}
