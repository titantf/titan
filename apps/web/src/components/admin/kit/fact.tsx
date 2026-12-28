import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

/**
 * One line of a case's facts, for inside a `<dl>`: the label with its value
 * beside it, also on a phone, so the case itself is not pushed off the screen.
 */
export function Fact({
	children,
	label,
	long = false,
}: {
	children: ReactNode;
	label: string;
	/** A written text or a player: gets the whole row under its label on a phone. */
	long?: boolean;
}) {
	return (
		<div
			className={cn(
				"grid sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4",
				long ? "gap-0.5" : "grid-cols-[6.5rem_minmax(0,1fr)] gap-3"
			)}
		>
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="wrap-anywhere min-w-0">{children}</dd>
		</div>
	);
}
