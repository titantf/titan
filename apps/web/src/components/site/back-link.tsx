import { cn } from "@hype/ui/lib/utils";
import { ArrowLeftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { TAP_TALL } from "@/lib/tap-area";

const ROW = `${TAP_TALL} group/back mb-2 -ml-1 flex w-fit max-w-full items-center gap-2 rounded-full py-1 pr-3 pl-1 font-medium text-muted-foreground text-sm outline-none transition-colors hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring`;

/** The arrow in its round chip, then the words. */
function BackLabel({ children }: { children: ReactNode }) {
	return (
		<>
			<span
				aria-hidden="true"
				className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/8 text-foreground transition-[background-color,translate] group-hover/back:bg-foreground/14 motion-safe:group-hover/back:-translate-x-0.5"
			>
				<ArrowLeftIcon className="size-3.5" strokeWidth={2.25} />
			</span>
			<span className="truncate">{children}</span>
		</>
	);
}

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
		<Link className={cn(ROW, className)} data-slot="back-link" href={href}>
			<BackLabel>{children}</BackLabel>
		</Link>
	);
}

/** The same, on a page that changes its own view instead of the address. */
export function BackButton({
	children,
	className,
	onClick,
}: {
	children: ReactNode;
	className?: string;
	onClick: () => void;
}) {
	return (
		<button
			className={cn(ROW, className)}
			data-slot="back-link"
			onClick={onClick}
			type="button"
		>
			<BackLabel>{children}</BackLabel>
		</button>
	);
}
