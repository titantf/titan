"use client";

import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import type { MentionCandidate } from "@/components/core/mention-picker/use-mention-search";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

/** Rows on the search page: one phone screen above the keyboard and a bit. */
const PAGE_LIMIT = 8;

/**
 * The players the viewer played, talked or traded with lately and the ones
 * online now, from the same ranking as every player picker (#1056).
 */
export function useRecentPlayers(limit: number, enabled = true) {
	const { data } = useQuery({
		enabled,
		queryFn: ({ signal }) =>
			api.get<{ items: MentionCandidate[] }>(
				"/api/core/search/users",
				{ limit, q: "" },
				{ signal }
			),
		queryKey: ["recent-players", limit],
		staleTime: 60_000,
	});
	return data?.items ?? [];
}

/**
 * One row: picture, name in their Titan+ colours, an online dot and why they
 * are here ("Played together 2h ago").
 */
export function RecentPlayerBody({ player: p }: { player: MentionCandidate }) {
	return (
		<>
			<PlayerPicture className="size-6" player={p} />
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="flex min-w-0 items-center gap-1.5">
					<PlayerName
						className="min-w-0 truncate"
						flair={p.flair}
						nameColor={p.nameColor}
						steamId={p.steamId}
						tags={p.tags}
					>
						{p.name}
					</PlayerName>
					<PlayerLevel steamId={p.steamId} />
					{p.online ? (
						<span
							aria-label="Online now"
							className="size-2 shrink-0 rounded-full bg-emerald-500"
							role="img"
							title="Online now"
						/>
					) : null}
				</span>
				{p.reason ? (
					<span className="truncate text-muted-foreground text-xs">
						{p.reason}
					</span>
				) : null}
			</span>
		</>
	);
}

/**
 * The search page before anything is typed, signed in: the phone's search tab
 * opens this page, so it starts with the same players as the ⌘K palette.
 */
export function RecentPlayersCard() {
	const { data: me } = useMe();
	const players = useRecentPlayers(PAGE_LIMIT, Boolean(me?.user));
	if (players.length === 0) {
		return null;
	}
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Recent players</CardTitle>
			</CardHeader>
			<CardContent className="space-y-1">
				{players.map((p) => (
					<Link
						className="flex min-h-11 items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
						href={`/u/${p.steamId}` as Route}
						key={p.steamId}
					>
						<RecentPlayerBody player={p} />
					</Link>
				))}
			</CardContent>
		</Card>
	);
}
