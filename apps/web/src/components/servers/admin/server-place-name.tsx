import type { StaffServerPlace } from "@hype/contracts/staff-server-place";
import { cn } from "@hype/ui/lib/utils";

import { Flag } from "@/components/core/flag";

import { placeFlag, placeLine } from "./server-place";

/**
 * A game server in a staff list: flag and name, then a small line with the
 * country, region and the address to connect to (titantf/titan#951). On a phone
 * both go on to a next line: the names of our servers start alike, so a cut
 * name could be any of them.
 */
export function ServerPlaceName({
	className,
	note,
	place,
	prefix,
}: {
	className?: string;
	/** Ends the small line: "hidden", "switched off". */
	note?: string | null;
	place: StaffServerPlace;
	/** Before the name, such as the server's short label. */
	prefix?: string;
}) {
	return (
		<span
			className={cn(
				"flex min-w-0 flex-col max-sm:whitespace-normal",
				className
			)}
		>
			<span className="flex min-w-0 items-center gap-1.5 font-medium">
				<Flag code={placeFlag(place)} />
				<span
					className="min-w-0 max-sm:break-words sm:truncate"
					title={place.name}
				>
					{prefix ? `${prefix} ` : ""}
					{place.name}
				</span>
			</span>
			<span className="font-mono font-normal text-muted-foreground text-xs max-sm:break-words sm:truncate">
				{placeLine(place, note)}
			</span>
		</span>
	);
}
