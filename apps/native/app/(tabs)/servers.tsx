import type { FavoriteServerList } from "@hype/contracts/push";
import { SectionList, Text, View } from "react-native";
import type { ServerRowData } from "@/components/server-row";
import { ServerRow } from "@/components/server-row";
import { Refresh, SectionTitle, Stat, StateView } from "@/components/ui";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useFavoriteServer } from "@/hooks/use-favorite-server";
import { useLiveRefresh } from "@/hooks/use-live";
import { useUserId } from "@/hooks/use-me";
import { formatNumber, timeAgo } from "@/lib/format";
import { paths } from "@/lib/query-keys";
import type { PlayerCount, ServersResponse, ServerView } from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

const toRow = (server: ServerView): ServerRowData => ({
	address: server.address,
	connectUrl: server.connectUrl,
	live: server.live,
	map: server.state?.mapName || server.state?.map || "",
	name: server.state?.hostname || server.alias || server.address,
	players: server.state ? server.state.players : null,
	region: server.region,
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
	const pull = usePullToRefresh(list.refresh, count.refresh, favorites.refresh);

	const servers = [...(list.data?.servers ?? [])].sort(
		(a, b) =>
			Number(b.live) - Number(a.live) ||
			(b.state?.players ?? 0) - (a.state?.players ?? 0)
	);
	const favoriteIds = new Set(
		(favorites.data?.items ?? []).map((f) => f.serverId)
	);
	const byId = new Map(servers.map((s) => [s.serverId, s]));
	const favoriteRows: ServerRowData[] = (favorites.data?.items ?? []).map(
		(f) => {
			const live = byId.get(f.serverId);
			return live
				? toRow(live)
				: {
						address: f.address,
						connectUrl: `steam://connect/${f.address}`,
						live: f.live !== null,
						map: f.live?.map ?? "",
						name: f.name,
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

	const sections = [
		...(favoriteRows.length > 0
			? [{ data: favoriteRows, title: "Favourites" }]
			: []),
		{ data: servers.map(toRow), title: "All servers" },
	];

	return (
		<SectionList
			className="flex-1 bg-background"
			keyExtractor={(item, index) => `${item.serverId}:${index}`}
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
							Updated {timeAgo(list.data.updatedAt)} · ▶ connects via Steam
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
