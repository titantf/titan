import { WINNINGS_NOTE } from "@hype/contracts/gem-withdrawals";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

/**
 * "Winnings can't be withdrawn", with the Terms behind it (#5104): the same line
 * at every game of chance, at chests and on the withdraw page.
 */
export function WinningsNote({ className }: { className?: string }) {
	return (
		<p
			className={cn("text-muted-foreground text-sm", className)}
			data-winnings-note=""
		>
			{WINNINGS_NOTE}{" "}
			<Link
				className="underline underline-offset-2"
				href="/terms#virtual-items"
			>
				Terms
			</Link>
		</p>
	);
}
