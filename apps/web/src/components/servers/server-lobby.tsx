"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { LiveStatus } from "@/components/live/live-status";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import type { TfClass } from "@/lib/class-avatar";
import { serverBrowserKey } from "@/lib/live/query-keys";
import { usePings } from "@/lib/ping/use-pings";
import { livePoll } from "@/lib/query-policy";

import { pingTargets, type Row, toRows } from "./browser-model";
import type { LobbyMe } from "./lobby/you-figure";
import { PlayView } from "./play/play-view";
import type { BrowserResponse } from "./types";
import { useFavorites } from "./use-favorites";
import { useMapThumbnails } from "./use-map-thumbnails";

const CONNECT_RE = /^[\w.-]+:\d{1,5}$/u;

/**
 * The Play page's ONE data container: every request the page makes for the
 * servers is here (the list polled every 5 s, the player's ping from their
 * own browser, their favourites, who is signed in, staff map thumbnails).
 * The view under it gets plain props, so when Engineering's new status
 * system replaces the heartbeat list, only this file changes.
 */
export function ServerLobby({
	initial,
	region,
	connect,
	live3d,
	stockClass,
}: {
	initial: BrowserResponse | null;
	region: string;
	connect?: string;
	/** The converted 3D class models are served here. */
	live3d: boolean;
	/** The figure's class for a first visit or a signed-out visitor. */
	stockClass: TfClass;
}) {
	const browser = useQuery({
		initialData: initial ?? undefined,
		queryFn: () =>
			api.get<BrowserResponse>("/api/servers", region ? { region } : undefined),
		queryKey: serverBrowserKey(region),
		refetchInterval: livePoll(5000),
		refetchIntervalInBackground: false,
		retry: false,
	});
	const { data: viewer } = useMe();
	const profile = viewer?.profile ?? null;
	const favoritesQuery = useFavorites(profile !== null);
	const thumbnails = useMapThumbnails();

	// Discord seed links: /servers?connect=<host:port> opens Steam.
	useEffect(() => {
		if (connect && CONNECT_RE.test(connect)) {
			window.location.href = `steam://connect/${connect}`;
		}
	}, [connect]);

	const servers = browser.data?.servers;
	const targets = useMemo(() => pingTargets(servers ?? []), [servers]);
	const { readings } = usePings(targets);
	const rows: Row[] = useMemo(
		() => toRows(servers ?? [], readings),
		[servers, readings]
	);
	const favorites = useMemo(
		() =>
			new Map<string, FavoriteServerDto>(
				(favoritesQuery.data?.items ?? []).map((f) => [f.serverId, f])
			),
		[favoritesQuery.data]
	);
	const me: LobbyMe | null =
		viewer && profile
			? {
					level: viewer.level,
					name: profile.name,
					nameColor: profile.nameColor || null,
					plus: viewer.plus,
					steamId: profile.steamId,
				}
			: null;
	if (!browser.data) {
		return browser.isError ? (
			<Empty className="rounded-2xl bg-card">
				<EmptyHeader>
					<EmptyTitle>The server list did not load</EmptyTitle>
					<EmptyDescription>
						Our game server list is not answering right now. Your games are not
						affected; try again in a moment.
					</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Button onClick={() => browser.refetch()} size="sm" variant="outline">
						Try again
					</Button>
				</EmptyContent>
			</Empty>
		) : (
			<Skeleton className="h-[64vh] min-h-[32rem] w-full rounded-3xl" />
		);
	}

	return (
		<>
			<PlayView
				favorites={favorites}
				live3d={live3d}
				me={me}
				region={region}
				rows={rows}
				sections={browser.data.sections}
				servers={browser.data.servers}
				stockClass={stockClass}
				thumbnails={thumbnails}
			/>
			<p className="mt-6 flex items-center justify-center gap-1.5 text-center text-muted-foreground text-xs">
				<LiveStatus pollingText="Refreshed every 5 seconds" /> · updated{" "}
				<RelativeTime date={browser.dataUpdatedAt || browser.data.updatedAt} />
			</p>
		</>
	);
}
