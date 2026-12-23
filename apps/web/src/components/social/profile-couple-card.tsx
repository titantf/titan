import type { Couple } from "@hype/contracts/chat";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { HeartIcon } from "lucide-react";
import Link from "next/link";

import { AuthorAvatar, AuthorName, RoleBadge } from "@/components/chat/author";
import { Num } from "@/components/core/num";
import { TimeAgo } from "@/components/social/time-ago";
import { COUPLES_HREF, togetherLabel } from "@/components/stats/couples-board";

/**
 * The profile's couple card (#764): who the player is married to, the couple's
 * score, rank on the couples board and time played together. The same
 * `Marriage` row the board and the in-game `!couple` menu read.
 */
export function ProfileCoupleCard({
	couple,
	steamId,
}: {
	couple: Couple;
	steamId: string;
}) {
	const partner =
		couple.partners[0].steamId === steamId
			? couple.partners[1]
			: couple.partners[0];
	const together = togetherLabel(couple.seconds);
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle className="flex items-center gap-1.5">
					<HeartIcon aria-hidden className="size-3.5 fill-current text-brand" />
					Married
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3">
				<div className="flex items-center gap-2.5">
					<AuthorAvatar author={partner} />
					<div className="min-w-0">
						<p className="flex min-w-0 items-center gap-1.5 text-sm">
							<AuthorName author={partner} className="min-w-0 truncate" />
							<RoleBadge badge={partner.badge} />
						</p>
						<p className="text-muted-foreground text-xs">
							since <TimeAgo date={couple.since} />
						</p>
					</div>
				</div>
				<dl className="grid grid-cols-3 gap-2 text-center text-xs">
					<div>
						<dt className="text-muted-foreground">Rank</dt>
						<dd className="font-medium text-sm tabular-nums">
							<Link className="hover:underline" href={COUPLES_HREF}>
								#<Num value={couple.rank} />
							</Link>
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Score</dt>
						<dd className="font-medium text-sm tabular-nums">
							<Num value={couple.score} />
						</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Together</dt>
						<dd className="font-medium text-sm tabular-nums">{together}</dd>
					</div>
				</dl>
			</CardContent>
		</Card>
	);
}
