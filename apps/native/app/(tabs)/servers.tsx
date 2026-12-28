import type { FavoriteServerList } from "@hype/contracts/push";
import { cleanServerName } from "@hype/contracts/server-name";
import { SectionList, Text, View } from "react-native";

import { ServerRow, type ServerRowData } from "@/components/server-row";
import { Stat } from "@/components/stat";
import { Refresh, SectionTitle, StateView } from "@/components/ui";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useFavoriteServer } from "@/hooks/use-favorite-server";
import { useLiveRefresh } from "@/hooks/use-live";
import { useUserId } from "@/hooks/use-me";
import { useNow } from "@/hooks/use-now";
import { formatNumber, timeAgo } from "@/lib/format";
import { paths } from "@/lib/query-keys";
import {
	byRoom,
	downWord,
	placeOf,
	runLine,
	seatNote,
	serverNameOf,
} from "@/lib/servers";
import type { PlayerCount, ServersResponse, ServerView } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const toRow = (server: ServerView, statusKnown?: boolean): ServerRowData => ({
	address: server.address,
	connectUrl: server.connectUrl,
	dailyRaid: server.dailyRaid,
	down: downWord(statusKnown),
	live: server.live,
	locked: server.state?.locked,
	map: server.state?.mapName || server.state?.map || "",
	name: serverNameOf(server),
	note: seatNote(server),
	players: server.state ? server.state.players : null,
	region: placeOf(server),
	run: runLine(server.state),
	seeding: server.state?.seeding,
	serverId: server.serverId,
	slots: server.state ? server.state.slots : null,
});

export default function ServersScreen() {
	const userId = useUserId();
	const liveRefresh = useLiveRefresh(30_000);
	const list = useApi<ServersResponse>(paths.servers, undefined, liveRefresh);
	const count = useApi<PlayerCount>(paths.playerCount, undefined, liveRefresh);
	const favorites = useApi<FavoriteServerList>(
		userId ? paths.favoriteServers : null,
		undefined,
		{ subscribed: liveRefresh.subscribed }
	);
	const toggle = useFavoriteServer();
	const now = useNow();
	const pull = usePullToRefresh(list.refresh, count.refresh, favorites.refresh);

	const statusKnown = list.data?.statusKnown;
	const servers = [...(list.data?.servers ?? [])].sort(byRoom);
	const favoriteIds = new Set(
		(favorites.data?.items ?? []).map((f) => f.serverId)
	);
	const byId = new Map(servers.map((s) => [s.serverId, s]));
	const favoriteRows: ServerRowData[] = (favorites.data?.items ?? []).map(
		(f) => {
			const live = byId.get(f.serverId);
			return live
				? toRow(live, statusKnown)
				: {
						address: f.address,
						connectUrl: `steam://connect/${f.address}`,
						down: downWord(statusKnown),
						live: f.live !== null,
						map: f.live?.map ?? "",
						name: cleanServerName(f.name) || f.address,
						players: f.live?.players ?? null,
						serverId: f.serverId,
						slots: f.live?.slots ?? null,
					};
		}
	);

	const onToggle = (server: ServerView | ServerRowData) => {
		const isFavorite = favoriteIds.has(server.serverId);
		const view = byId.get(server.serverId);
		toggle.mutate({
			favorited: !isFavorite,
			server: view,
			serverId: server.serverId,
		});
	};

	// A section's key goes in front of its rows' keys, so a server that is in
	// both has two, and a row keeps its own when the order changes.
	const sections = [
		...(favoriteRows.length > 0
			? [{ data: favoriteRows, key: "favourites", title: "Favourites" }]
			: []),
		{
			data: servers.map((server) => toRow(server, statusKnown)),
			key: "all",
			title: "All servers",
		},
	];

	return (
		<SectionList
			className="flex-1 bg-background"
			keyExtractor={(item) => item.serverId}
			ListEmptyComponent={
				<StateView
					empty={{ icon: "server-outline", title: "No servers" }}
					error={list.error}
					loading={list.loading}
					onRetry={list.refresh}
				/>
			}
			ListHeaderComponent={
				<View className="gap-2 px-4 pt-4 pb-1">
					<View className="flex-row gap-2">
						<Stat
							label="Players in-game"
							value={count.data ? formatNumber(count.data.ingame) : "–"}
						/>
						<Stat
							label="Live servers"
							value={count.data ? formatNumber(count.data.servers) : "–"}
						/>
					</View>
					{list.data ? (
						<Text className="text-muted text-xs">
							Updated {timeAgo(list.data.updatedAt, now)} · ▶ connects via Steam
							{userId ? " · ☆ favourites get seeding alerts" : ""}
						</Text>
					) : null}
				</View>
			}
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
			renderItem={({ item }) => (
				<ServerRow
					favorite={favoriteIds.has(item.serverId)}
					onToggleFavorite={userId ? () => onToggle(item) : undefined}
					server={item}
				/>
			)}
			renderSectionHeader={({ section }) =>
				servers.length > 0 ? (
					<View className="bg-background">
						<SectionTitle>{section.title}</SectionTitle>
					</View>
				) : null
			}
			sections={servers.length > 0 || favoriteRows.length > 0 ? sections : []}
			stickySectionHeadersEnabled={false}
		/>
	);
}
