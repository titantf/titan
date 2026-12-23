import type { PlayerBanHistory } from "@hype/contracts/public-bans";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import { banWhereLabel, playerBansHref } from "@/lib/ban-board";

import { BanLength } from "./ban-cells";
import { BanStatusBadge } from "./ban-status-badge";

/**
 * The "Ban history" card of a profile (titantf/titan#433): the player's
 * latest bans and a link to all of them on the Ban Board. Nothing for a
 * player who was never banned.
 */
export function ProfileBanHistory({
	history,
	now,
	steamId,
}: {
	history: PlayerBanHistory | null;
	/** The render time, for "Ends" or "Ended". */
	now: number;
	steamId: string;
}) {
	if (!history || history.total === 0) {
		return null;
	}
	const more = history.total - history.items.length;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Ban history</CardTitle>
				<CardDescription>
					{history.total === 1 ? "1 ban" : `${history.total} bans`} on record
				</CardDescription>
				{history.active ? (
					<CardAction>
						<Badge variant="destructive">Active ban</Badge>
					</CardAction>
				) : null}
			</CardHeader>
			<CardContent className="space-y-3">
				<ul className="divide-y">
					{history.items.map((ban) => (
						<li className="space-y-1 py-2 first:pt-0" key={ban.id}>
							<div className="flex items-start justify-between gap-2">
								<p className="min-w-0 break-words font-medium text-sm">
									{ban.reason || "No reason given"}
								</p>
								<BanStatusBadge status={ban.status} />
							</div>
							<div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
								<span>
									Issued <ViewerDate at={ban.createdAt} />
								</span>
								<span>{banWhereLabel(ban)}</span>
							</div>
							<div className="text-xs">
								<BanLength ban={ban} now={now} />
							</div>
						</li>
					))}
				</ul>
				<Button
					className="w-full"
					nativeButton={false}
					render={<Link href={playerBansHref(steamId)} />}
					size="sm"
					variant="outline"
				>
					{more > 0
						? `See all ${history.total} on the Ban Board`
						: "See all on the Ban Board"}
				</Button>
			</CardContent>
		</Card>
	);
}
