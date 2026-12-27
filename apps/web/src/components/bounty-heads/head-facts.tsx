import type { BountyHead } from "@hype/contracts/bounty-head";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { Credits } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { PlayerRole } from "@/components/player/player-level";
import { PlayerLink } from "@/components/social/profile-hover";

function Fact({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div className="min-w-0">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="break-words font-semibold text-sm">{children}</dd>
		</div>
	);
}

/** Whose head it is, the bounty on it, and when and where it was taken. */
export function HeadFacts({
	className,
	head,
}: {
	className?: string;
	head: BountyHead;
}) {
	return (
		<dl className={cn("grid grid-cols-2 gap-x-4 gap-y-2", className)}>
			<Fact label="Head of">
				{/* No SteamID: the player deleted their account. */}
				{head.victim.steamId ? (
					<>
						<PlayerLink
							className="text-brand-text hover:underline"
							steamId={head.victim.steamId}
						>
							{head.victim.name}
						</PlayerLink>
						<PlayerRole
							className="ms-1 align-[-0.125em]"
							marks
							steamId={head.victim.steamId}
						/>
					</>
				) : (
					head.victim.name
				)}
			</Fact>
			<Fact label="Bounty">
				<Credits cents={head.amountCents} />
			</Fact>
			<Fact label="Taken on">
				<ViewerDate at={head.claimedAt} />
			</Fact>
			{head.server ? <Fact label="Server">{head.server.name}</Fact> : null}
		</dl>
	);
}
