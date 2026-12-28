"use client";

import type { LegendHealEvent } from "@hype/contracts/legends-hunt";
import type { LegendBossStats } from "@hype/contracts/legends-stats";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { api } from "@/lib/api-client";
import { livePoll, retryUpTo } from "@/lib/query-policy";

import { fightFeed, healPreventedText } from "./legends-fight-heal";
import {
	LEGENDS_NEWS_PATH,
	LEGENDS_NEWS_SLUG,
	legendsNewsFrom,
} from "./legends-fight-text";
import { LegendsHuntTime } from "./legends-hunt-time";
import { LegendsLoadFailed } from "./legends-load-failed";

/** News comes a few times a day; a read a minute is plenty. */
const REFRESH_MS = 60_000;

/**
 * The fight's news: phase changes, filled and missed orders, the vote's
 * result and the final blow, as the site's "Return of the Legends" news bot
 * posted them (GET /api/social/bots/return-of-the-legends), and the
 * legend's heals from the fight read (#1002) as green lines ("Poot Man
 * healed 2,000 HP: missed order"), newest first, with a link to the bot's
 * page for the rest. Over them, the legend's "Healing prevented" total from
 * its stats (GET /api/legends/stats/:slot), once there is one.
 */
export function FightNews({
	heals = [],
	slot,
}: {
	/** The legend's recent heals, newest first; none on an older API. */
	heals?: readonly LegendHealEvent[];
	/** The legend on the stage, for its healing prevented total. */
	slot?: number;
}) {
	const { data, isError, isPending, refetch } = useQuery({
		queryFn: async () => legendsNewsFrom(await api.get(LEGENDS_NEWS_PATH)),
		queryKey: ["legends", "news", LEGENDS_NEWS_PATH],
		refetchInterval: livePoll(REFRESH_MS),
		refetchIntervalInBackground: false,
		retry: retryUpTo(1),
	});
	// The boss stats' read (same key as legends-boss-stats.tsx, one fetch).
	const statsPath = `/api/legends/stats/${slot ?? 0}`;
	const stats = useQuery({
		enabled: slot !== undefined,
		queryFn: () => api.get<LegendBossStats>(statsPath),
		queryKey: ["legends", "stats", slot ?? 0],
		refetchInterval: livePoll(REFRESH_MS),
		refetchIntervalInBackground: false,
		retry: retryUpTo(1),
	});
	const prevented = healPreventedText(stats.data?.totals);
	const lines = fightFeed(data ?? [], heals);
	const titleId = "rotl-news-title";
	let body = (
		<ul aria-busy="true" className="rotl-news-list">
			<li className="rotl-news-wait" />
			<li className="rotl-news-wait" />
		</ul>
	);
	if (isError && lines.length === 0) {
		body = <LegendsLoadFailed onRetry={refetch} what="news" />;
	} else if (!isPending && lines.length === 0) {
		body = (
			<p className="rotl-board-empty">
				No news yet. Phase changes, filled orders, heals and the final blow show
				up here as they happen.
			</p>
		);
	} else if (lines.length > 0) {
		body = (
			<ul className="rotl-news-list">
				{lines.map((line) => (
					<li
						className="rotl-news-item"
						data-heal={line.heal ? "" : undefined}
						key={line.id}
					>
						<LegendsHuntTime value={line.at} />
						<b className="rotl-news-title">{line.title}</b>
						{/* A heal's line is its title too: show it once. */}
						{line.text && line.text !== line.title ? (
							<p className="rotl-news-text">{line.text}</p>
						) : null}
					</li>
				))}
			</ul>
		);
	}
	return (
		<section aria-labelledby={titleId} className="rotl-board-card rotl-news">
			<header className="rotl-board-head">
				<h4 id={titleId}>Fight news</h4>
				<Link
					className="rotl-board-link"
					href={`/bots/${LEGENDS_NEWS_SLUG}` as Route}
				>
					All news
					<ArrowRightIcon aria-hidden="true" className="size-4" />
				</Link>
			</header>
			{prevented ? <p className="rotl-news-prevented">{prevented}</p> : null}
			{body}
		</section>
	);
}
