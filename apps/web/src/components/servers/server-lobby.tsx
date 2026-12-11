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
import { useEffect, useMemo, useState } from "react";

import { LiveStatus } from "@/components/live/live-status";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import type { TfClass } from "@/lib/class-avatar";
import { serverBrowserKey } from "@/lib/live/query-keys";
import { usePings } from "@/lib/ping/use-pings";
import { livePoll } from "@/lib/query-policy";
import type { Row } from "./browser-model";
import { pingTargets, toRows } from "./browser-model";
import type { LobbyMe } from "./lobby/you-figure";
import type { PickerView } from "./lobby-picker";
import { LobbyView } from "./lobby-view";
import { coverOf } from "./modes";
import type { BrowserResponse } from "./types";
import { useFavorites } from "./use-favorites";
import { useMapThumbnails } from "./use-map-thumbnails";

const CONNECT_RE = /^[\w.-]+:\d{1,5}$/u;

/** Writes the lobby's place and view into the address bar (no navigation). */
function useUrlParam(name: string, initial: string) {
	const [value, setValue] = useState(initial);
	const set = (next: string) => {
		setValue(next);
		const url = new URL(window.location.href);
		if (next) {
			url.searchParams.set(name, next);
		} else {
			url.searchParams.delete(name);
		}
		window.history.replaceState(window.history.state, "", url);
	};
	return [value, set] as const;
}

/**
 * The servers page's ONE data container: every request the lobby makes is
 * here (the server list polled every 5 s, the player's ping from their own
 * browser, their favourites, the staff map thumbnails, who is signed in).
 * The view under it gets plain props, so when Engineering's new status
 * system replaces the heartbeat list, only this file changes.
 */
export function ServerLobby({
	initial,
	region,
	connect,
	place: initialPlace = "",
	view: initialView = "shelves",
	live3d,
	stockClass,
}: {
	initial: BrowserResponse | null;
	region: string;
	connect?: string;
	place?: string;
	view?: PickerView;
	live3d: boolean;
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
	const thumbnails = useMapThumbnails();
	const { data: viewer } = useMe();
	const profile = viewer?.profile ?? null;
	const favoritesQuery = useFavorites(profile !== null);

	// Discord seed links: /servers?connect=<host:port> opens Steam.
	useEffect(() => {
		if (connect && CONNECT_RE.test(connect)) {
			window.location.href = `steam://connect/${connect}`;
		}
	}, [connect]);

	const [place, setPlace] = useUrlParam("place", initialPlace);
	const [view, setView] = useUrlParam(
		"view",
		initialView === "list" ? "list" : ""
	);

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
			<Skeleton className="h-[72vh] min-h-[560px] w-full rounded-3xl" />
		);
	}

	return (
		<>
			<LobbyView
				coverOf={(row) => coverOf(row.server, thumbnails)}
				favorites={favorites}
				live3d={live3d}
				me={me}
				onPlace={(code) => setPlace(code ?? "")}
				onView={(next) => setView(next === "list" ? "list" : "")}
				place={place}
				region={region}
				rows={rows}
				sections={browser.data.sections}
				servers={browser.data.servers}
				stockClass={stockClass}
				view={view === "list" ? "list" : "shelves"}
			/>
			<p className="mt-6 flex items-center justify-center gap-1.5 text-center text-muted-foreground text-xs">
				<LiveStatus pollingText="Refreshed every 5 seconds" /> · updated{" "}
				<RelativeTime date={browser.dataUpdatedAt || browser.data.updatedAt} />
			</p>
		</>
	);
}
