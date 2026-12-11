import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/** The display-face heading of a section on a page (under its PageHeader). */
export const SECTION_TITLE =
	"font-display font-extrabold text-2xl uppercase leading-none";

/** A smaller display heading, for a side column or a card on a detail page. */
export const SIDE_TITLE =
	"font-display font-extrabold text-lg uppercase leading-none";

/**
 * A section's heading row: the title in the display face, an optional line
 * under it and actions on the right (a "View all", a "New" button).
 */
export function SectionTitle({
	id,
	children,
	hint,
	action,
	className,
}: {
	/** Set it and point the section's `aria-labelledby` at it. */
	id?: string;
	children: ReactNode;
	hint?: ReactNode;
	action?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex flex-wrap items-end justify-between gap-x-3 gap-y-2",
				className
			)}
		>
			<div className="min-w-0 space-y-1">
				<h2 className={SECTION_TITLE} id={id}>
					{children}
				</h2>
				{hint ? <p className="text-muted-foreground text-sm">{hint}</p> : null}
			</div>
			{action ? (
				<div className="flex flex-wrap items-center gap-2">{action}</div>
			) : null}
		</div>
	);
}
