import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { SlidersHorizontalIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The Filters button of a list on a phone: "Filters", or "Filters (2)" while
 * two filters are on. Opens the list's FilterSheet. The page hides it from
 * the size where its filters show in place (`className`, e.g. "lg:hidden").
 */
export function FiltersButton({
	active,
	children,
	onClick,
	open,
	className,
}: {
	/** Filters that are on now. */
	active: number;
	/** After the words: the mark of what a filter inside leads to. */
	children?: ReactNode;
	onClick: () => void;
	/** Its sheet is open now. */
	open?: boolean;
	className?: string;
}) {
	return (
		<Button
			aria-expanded={open}
			aria-haspopup="dialog"
			className={cn("shrink-0", className)}
			onClick={onClick}
			variant="outline"
		>
			<SlidersHorizontalIcon data-icon="inline-start" />
			{active > 0 ? `Filters (${active})` : "Filters"}
			{children}
		</Button>
	);
}
