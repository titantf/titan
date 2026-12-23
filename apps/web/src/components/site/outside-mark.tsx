import { opensNewTab } from "@hype/contracts/own-site";
import { cn } from "@hype/ui/lib/utils";
import { ExternalLinkIcon } from "lucide-react";

/** The outside-link icon, only on third-party addresses (ours stay in the tab). */
export function OutsideMark({
	className,
	href,
}: {
	className?: string;
	href: string;
}) {
	return opensNewTab(href) ? (
		<>
			<ExternalLinkIcon
				aria-hidden="true"
				className={cn("size-3.5 shrink-0 opacity-60", className)}
			/>
			<span className="sr-only">(opens in a new tab)</span>
		</>
	) : null;
}
