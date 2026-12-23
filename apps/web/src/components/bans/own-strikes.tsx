"use client";

import {
	type OwnStrike,
	type OwnStrikesResponse,
	STRIKE_SOURCE_TEXT,
	strikeCountText,
} from "@hype/contracts/strikes";
import { Badge } from "@hype/ui/components/badge";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { ViewerDate } from "@/components/core/viewer-date";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

/** Where it came from: the server's name, or "Website" / "False ban". */
const strikeOrigin = (strike: OwnStrike): string =>
	strike.serverName || STRIKE_SOURCE_TEXT[strike.source];

/**
 * A player's own strikes (#221): how many count, why each was given, and what
 * the limit means. Nothing for a player who never had one.
 */
export function OwnStrikesCard({
	className,
	strikes,
}: {
	className?: string;
	strikes: OwnStrikesResponse | null | undefined;
}) {
	if (!strikes || strikes.items.length === 0) {
		return null;
	}
	return (
		<Card className={className} id="strikes" size="sm">
			<CardHeader>
				<CardTitle>Your strikes</CardTitle>
				<CardDescription>
					Strikes don't expire. At {strikes.limit} strikes you can be banned for
					good from the site and every Titan server. If one is wrong, tell staff
					in a{" "}
					<Link className="underline" href="/tickets">
						support ticket
					</Link>
					.
				</CardDescription>
				<CardAction>
					<Badge variant={strikes.active > 0 ? "destructive" : "secondary"}>
						{strikes.active > 0
							? strikeCountText(strikes.active, strikes.limit)
							: "None count now"}
					</Badge>
				</CardAction>
			</CardHeader>
			<CardContent>
				<ul className="divide-y">
					{strikes.items.map((strike) => (
						<li className="space-y-1 py-2 first:pt-0 last:pb-0" key={strike.id}>
							<div className="flex items-start justify-between gap-2">
								<p className="min-w-0 break-words font-medium text-sm">
									{strike.reason}
								</p>
								{strike.removedAt ? (
									<Badge variant="secondary">Taken back</Badge>
								) : null}
							</div>
							<div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
								<span>
									Given <ViewerDate at={strike.createdAt} />
								</span>
								<span>{strikeOrigin(strike)}</span>
								{strike.removedAt ? (
									<span>
										Taken back <ViewerDate at={strike.removedAt} />
									</span>
								) : null}
							</div>
						</li>
					))}
				</ul>
			</CardContent>
		</Card>
	);
}

/** The same card for the signed-in viewer, loaded in the browser (Ban Board). */
export function OwnStrikes({ className }: { className?: string }) {
	const { data: me } = useMe();
	const owner = me?.user.id;
	const { data } = useQuery({
		enabled: Boolean(owner),
		queryFn: () => api.get<OwnStrikesResponse>("/api/me/strikes"),
		queryKey: ["me", "strikes", owner],
	});
	return owner ? <OwnStrikesCard className={className} strikes={data} /> : null;
}
