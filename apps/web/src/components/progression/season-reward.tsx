"use client";

import type { FlairMine } from "@hype/contracts/flair";
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { flairListedFor } from "@hype/contracts/flair-listing";
import { Button } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Swatch } from "@/components/flair/flair-preview";
import { FLAIR_QUERY_KEY } from "@/components/flair/use-my-flair";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

const UNTIL = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});

/**
 * The open season's Flair rewards on the contracts tab: what each one is, how
 * many season contracts it takes and how far the player is. Shows nothing
 * signed out, outside a season or while no contract of the season is on
 * offer (the listing rule of @hype/contracts/flair-listing), unless the
 * player already owns the reward. The server gives the item at the turn-in
 * that reaches the goal; this only reads GET /api/flair/mine.
 */
export function SeasonRewards() {
	const { data: me } = useMe();
	const { data } = useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<FlairMine>("/api/flair/mine"),
		queryKey: FLAIR_QUERY_KEY,
	});
	if (!data) {
		return null;
	}
	return <SeasonRewardsView mine={data} steamId={me?.profile?.steamId ?? ""} />;
}

/** The reward cards for a given GET /api/flair/mine answer (also used by the preview page). */
export function SeasonRewardsView({
	mine,
	steamId,
}: {
	mine: Pick<FlairMine, "owned" | "seasonProgress">;
	steamId: string;
}) {
	// `?? []`: an API from before this field answers without it for a moment during a deploy.
	const progress = mine.seasonProgress ?? [];
	if (progress.length === 0) {
		return null;
	}
	const owned = new Set(mine.owned);
	const listing = { now: Date.now(), owned, seasonProgress: progress };
	const cards = progress.flatMap((p) => {
		const item = findFlairItem(p.itemId);
		const season = item?.season;
		return item && season && flairListedFor(item, listing)
			? [{ item, p, season }]
			: [];
	});
	if (cards.length === 0) {
		return null;
	}
	return (
		<div className="space-y-3 lg:col-span-2">
			{cards.map(({ item, p, season }) => {
				const earned = owned.has(item.id);
				// `until` is the first moment after the season: its last day is the day before.
				const lastDay = UNTIL.format(new Date(season.until - 1));
				const status = earned
					? "Earned. It is yours to keep."
					: `Complete ${p.need} ${season.contractsName} by ${lastDay} to earn it.`;
				return (
					<section
						aria-label={`${season.label} reward`}
						className="flex flex-wrap items-center gap-4 rounded-lg border p-3"
						data-season-reward={item.id}
						key={item.id}
					>
						<div className="w-16 shrink-0">
							<Swatch item={item} kind={item.kind} owner={steamId} />
						</div>
						<div className="min-w-48 flex-1 space-y-1.5">
							<p className="font-medium text-sm">
								{season.label} reward: <ColouredText text={item.name} />
							</p>
							<p className="text-muted-foreground text-xs">{status}</p>
							<div className="flex items-center gap-2">
								<Progress
									aria-label={`${p.done} of ${p.need} ${season.contractsName}`}
									className="w-full max-w-64"
									value={(p.done / p.need) * 100}
								/>
								<span className="shrink-0 whitespace-nowrap text-muted-foreground text-xs tabular-nums">
									{p.done} of {p.need}
								</span>
							</div>
						</div>
						{earned ? (
							<Button
								nativeButton={false}
								render={<Link href="/loadout#look" />}
								size="sm"
								variant="outline"
							>
								Wear it
							</Button>
						) : null}
					</section>
				);
			})}
		</div>
	);
}
