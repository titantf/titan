"use client";

import type { FollowListPage } from "@hype/contracts/follows";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";

import { AwayMark } from "@/components/core/presence-dot";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { announceJoin } from "@/components/servers/announce-join";
import type {
	BrowserResponse,
	LivePlayer,
	ServerView,
} from "@/components/servers/types";
import { serverName } from "@/components/servers/utils";
import { profileHref } from "@/components/site/user-chip";
import { followKeys } from "@/components/social/follow-queries";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";
import { serverBrowserKey } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";

import {
	WidgetButton,
	WidgetCard,
	WidgetEmpty,
	WidgetLoading,
} from "../widget-card";
import { firstLoad, WidgetFailed } from "../widget-failed";
import { useWidgetSeed } from "../widget-seed";

/** Rows the widget shows. */
const FRIEND_ROWS = 5;
/** Follow list reads: the API's MAX_LIMIT a page, FOLLOW_MAX (1000) in all. */
const FOLLOW_PAGE = 100;
const FOLLOW_PAGES = 10;
/** Who you follow changes rarely; the server list carries the live part. */
const FOLLOWING_STALE_MS = 5 * 60_000;

/** A followed player and the live server they are on. */
export interface FriendPlaying {
	player: LivePlayer;
	server: ServerView;
}

/**
 * The players in `following` (SteamID64s) who are on a live server now, in
 * the server list's order, each once. Pure: the widget and the test share it.
 */
export function friendsPlaying(
	following: Iterable<string>,
	browser: { servers: readonly ServerView[] } | null | undefined
): FriendPlaying[] {
	const wanted = new Set(following);
	const seen = new Set<string>();
	const rows: FriendPlaying[] = [];
	for (const server of browser?.servers ?? []) {
		if (!(server.live && server.state)) {
			continue;
		}
		for (const player of server.players) {
			if (wanted.has(player.steamId) && !seen.has(player.steamId)) {
				seen.add(player.steamId);
				rows.push({ player, server });
			}
		}
	}
	return rows;
}

/**
 * Everyone the viewer follows, as SteamID64s (GET
 * /api/social/follows/:steamId/following, every page up to the follow cap).
 * The profile's Following list reads pages with an infinite query under
 * followKeys.list(steamId, "following"); this read sits under that key with
 * "all" added, so a follow or unfollow marks it old too.
 */
export function useFollowingIds(steamId: string | null) {
	return useQuery({
		enabled: steamId !== null,
		queryFn: async () => {
			const ids: string[] = [];
			let cursor: string | undefined;
			for (let page = 0; page < FOLLOW_PAGES; page += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: each page needs the cursor of the one before
				const result = await api.get<FollowListPage<{ steamId: string }>>(
					`/api/social/follows/${steamId}/following`,
					{ cursor, limit: FOLLOW_PAGE }
				);
				ids.push(...result.items.map((row) => row.player.steamId));
				if (!result.nextCursor) {
					break;
				}
				cursor = result.nextCursor;
			}
			return ids;
		},
		queryKey: [...followKeys.list(steamId ?? "", "following"), "all"],
		retry: false,
		staleTime: FOLLOWING_STALE_MS,
	});
}

function FriendLine({ row }: { row: FriendPlaying }) {
	const t = useT();
	const { player, server } = row;
	const href = profileHref(player.steamId);
	const name = serverName(server);
	return (
		<li className="flex items-center gap-3 py-1.5">
			<PlayerPicture player={player} size="sm" />
			<span className="min-w-0 flex-1">
				<span className="flex min-w-0 items-center gap-1.5">
					{href ? (
						<Link
							className="min-w-0 truncate font-semibold text-sm hover:underline"
							href={href}
						>
							<ReadFlairName steamId={player.steamId}>
								{player.name}
							</ReadFlairName>
						</Link>
					) : (
						<span className="min-w-0 truncate font-semibold text-sm">
							{player.name}
						</span>
					)}
					<PlayerBadges
						level={player.level}
						marks="icon"
						rebirths={player.rebirths}
						steamId={player.steamId}
					/>
					{player.away ? <AwayMark /> : null}
				</span>
				<span className="block truncate text-muted-foreground text-xs">
					{name}
				</span>
			</span>
			<WidgetButton
				external
				href={server.connectUrl}
				label={t("Join {player} on {server}", {
					player: player.name,
					server: name,
				})}
				onClick={announceJoin}
			>
				{t("Join")}
			</WidgetButton>
		</li>
	);
}

/**
 * Friends playing: the players you follow ("friends") who are on a live
 * Titan server now, with Join (steam://connect). There is no presence API:
 * this joins two reads in the browser, who you follow and the server list
 * (GET /api/servers, the Play page's own query and key, started from what
 * the page read on the server).
 */
export function FriendsWidget() {
	const t = useT();
	const me = useMe();
	const steamId = me.data?.user.steamId ?? null;
	const seed = useWidgetSeed();
	const following = useFollowingIds(steamId);
	const browser = useQuery({
		enabled: steamId !== null,
		initialData: seed.servers ?? undefined,
		queryFn: () => api.get<BrowserResponse>("/api/servers"),
		queryKey: serverBrowserKey(""),
		refetchInterval: livePoll(15_000),
		refetchIntervalInBackground: false,
		retry: false,
	});

	let body: ReactNode;
	if (me.isPending) {
		body = <WidgetLoading rows={3} />;
	} else if (!steamId) {
		body = (
			<WidgetEmpty>
				<Link
					className="font-semibold text-brand-text hover:underline"
					href="/login"
				>
					Sign in
				</Link>{" "}
				to see which players you follow are on a server.
			</WidgetEmpty>
		);
	} else if (firstLoad(following) || firstLoad(browser)) {
		body = <WidgetLoading rows={3} />;
	} else if (following.data && browser.data) {
		const all = friendsPlaying(following.data, browser.data);
		const rows = all.slice(0, FRIEND_ROWS);
		body =
			rows.length > 0 ? (
				<ul className="divide-y divide-foreground/5">
					{rows.map((row) => (
						<FriendLine key={row.player.steamId} row={row} />
					))}
				</ul>
			) : (
				<WidgetEmpty>
					{t("None of the players you follow are on a server.")}
				</WidgetEmpty>
			);
	} else {
		body = (
			<WidgetFailed queries={[following, browser]}>
				{t("Could not load who is playing.")}
			</WidgetFailed>
		);
	}

	return <WidgetCard title={t(HOME_WIDGET_TITLES.friends)}>{body}</WidgetCard>;
}
