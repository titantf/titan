import Ionicons from "@expo/vector-icons/Ionicons";
import type { FavoriteServerList } from "@hype/contracts/push";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native/button";
import { useThemeColor } from "heroui-native/hooks";
import { Pressable, ScrollView, Text, View } from "react-native";

import {
	Avatar,
	InfoRow,
	Pill,
	Refresh,
	SectionTitle,
	StateView,
	ToggleRow,
} from "@/components/ui";
import { useApi, usePullToRefresh } from "@/hooks/use-api";
import { useConnect } from "@/hooks/use-connect";
import { useFavoriteServer } from "@/hooks/use-favorite-server";
import { useLiveRefresh } from "@/hooks/use-live";
import { useUserId } from "@/hooks/use-me";
import { formatNumber } from "@/lib/format";
import { paths } from "@/lib/query-keys";
import {
	downWord,
	placeOf,
	playerFacts,
	seatNote,
	serverNameOf,
	waveOf,
} from "@/lib/servers";
import type {
	LivePlayer,
	ServerDetailResponse,
	ServersResponse,
} from "@/lib/types";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

type DetailServer = ServerDetailResponse["server"];

const TEAM_ORDER: Record<LivePlayer["team"], number> = {
	blu: 1,
	red: 0,
	spectator: 2,
};

function PlayerRow({ player }: { player: LivePlayer }) {
	const facts = playerFacts(player);
	return (
		<View
			accessibilityLabel={`${player.name}, ${facts.join(", ")}, ${player.sessionMinutes} minutes`}
			accessible
			className="flex-row items-center gap-3 border-border border-b px-4 py-2.5"
		>
			<Avatar size={28} uri={player.avatar} />
			<View className="flex-1">
				<Text className="text-foreground text-sm" numberOfLines={1}>
					{player.name}
					{player.plus ? " +" : ""}
				</Text>
				<Text className="text-muted text-xs">{facts.join(" · ")}</Text>
			</View>
			<Text className="text-muted text-xs tabular-nums">
				{player.sessionMinutes}m
			</Text>
		</View>
	);
}

function ServerPills({
	server,
	unknown,
}: {
	server: DetailServer;
	unknown: boolean;
}) {
	const { state } = server;
	const note = seatNote(server);
	// Players who are joining have a row of their own below.
	const seats = note.endsWith("joining") ? "" : note;
	let status = unknown ? "Status unknown" : "Offline";
	if (server.live) {
		status = "Online";
	}
	return (
		<View className="flex-row flex-wrap gap-2">
			<Pill inverted={server.live}>{status}</Pill>
			{seats ? <Pill>{seats}</Pill> : null}
			{server.dailyRaid ? <Pill>Daily raid 2X</Pill> : null}
			{state?.seeding ? <Pill>Seeding +50% XP</Pill> : null}
			{state?.locked ? <Pill>Password</Pill> : null}
		</View>
	);
}

function StateRows({ state }: { state: NonNullable<DetailServer["state"]> }) {
	const wave = waveOf(state);
	return (
		<>
			{state.mission ? (
				<InfoRow label="Mission" value={state.missionName || state.mission} />
			) : null}
			{wave ? <InfoRow label="Wave" value={wave} /> : null}
			{state.status ? <InfoRow label="Status" value={state.status} /> : null}
			{state.nextMap ? (
				<InfoRow label="Next map" value={state.nextMap} />
			) : null}
			<InfoRow label="Bots" value={formatNumber(state.bots)} />
			{state.connecting > 0 ? (
				<InfoRow label="Connecting" value={formatNumber(state.connecting)} />
			) : null}
		</>
	);
}

export default function ServerScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const userId = useUserId();
	const liveRefresh = useLiveRefresh(15_000);
	const detail = useApi<ServerDetailResponse>(
		id ? paths.server(id) : null,
		undefined,
		liveRefresh
	);
	// Only the list says whether a server without a state is really down.
	const list = useApi<ServersResponse>(
		detail.data && !detail.data.server.state ? paths.servers : null,
		undefined,
		liveRefresh
	);
	const favorites = useApi<FavoriteServerList>(
		userId ? paths.favoriteServers : null,
		undefined,
		{ subscribed: liveRefresh.subscribed }
	);
	const favorite = useFavoriteServer();
	const connector = useConnect();
	const muted = useThemeColor("muted");
	const pull = usePullToRefresh(detail.refresh, favorites.refresh);

	const server = detail.data?.server;
	if (!server) {
		return (
			<View className="flex-1 bg-background">
				<StateView
					error={detail.error}
					loading={detail.loading}
					onRetry={detail.refresh}
				/>
			</View>
		);
	}
	const { state } = server;
	const unknown = !state && downWord(list.data?.statusKnown) === "unknown";
	const name = serverNameOf(server);
	const fav = favorites.data?.items.find((f) => f.serverId === server.serverId);
	const players = [...(server.players ?? [])].sort(
		(a, b) => TEAM_ORDER[a.team] - TEAM_ORDER[b.team] || b.level - a.level
	);
	const peak24h = Math.max(
		0,
		...(detail.data?.stats.last24h ?? []).map((s) => s.players)
	);

	return (
		<ScrollView
			className="flex-1 bg-background"
			contentContainerClassName="pb-10"
			refreshControl={
				<Refresh onRefresh={pull.refresh} refreshing={pull.refreshing} />
			}
		>
			<Stack.Screen options={{ title: name }} />
			<View className="gap-2 px-4 pt-5">
				<ServerPills server={server} unknown={unknown} />
				<Text className="font-bold text-foreground text-xl">{name}</Text>
				<Text className="text-muted text-sm">
					{state?.mapName || state?.map || "No map"} · {placeOf(server)}
				</Text>
			</View>
			<View className="px-4 pt-4">
				<Button
					accessibilityHint="Opens Steam and joins this server, or shows the address to copy"
					isDisabled={!(server.live || unknown)}
					onPress={() => {
						connector.connect(server.connectUrl).catch(() => undefined);
					}}
				>
					<Button.Label>
						{server.live && state
							? `Connect · ${state.players}/${state.slots}`
							: (unknown && "Connect") || "Server offline"}
					</Button.Label>
				</Button>
			</View>

			{userId ? (
				<View className="mt-4 border-border border-t">
					<ToggleRow
						description="Pinned to the top of the server list"
						label="Favourite"
						onChange={(value) =>
							favorite.mutate({
								favorited: value,
								server,
								serverId: server.serverId,
							})
						}
						value={Boolean(fav)}
					/>
					<ToggleRow
						description="Push me when this server starts seeding"
						disabled={!fav}
						label="Seeding alerts"
						onChange={(value) =>
							favorite.mutate({
								favorited: true,
								seedingAlerts: value,
								server,
								serverId: server.serverId,
							})
						}
						value={fav?.seedingAlerts ?? false}
					/>
				</View>
			) : null}

			<SectionTitle>Server</SectionTitle>
			<View className="border-border border-t">
				<Pressable
					accessibilityHint="Copies the address"
					accessibilityLabel={`Address ${server.address}`}
					accessibilityRole="button"
					onLongPress={() => connector.copy(server.address)}
					onPress={() => connector.copy(server.address)}
				>
					<InfoRow
						label="Address"
						value={
							<View className="shrink flex-row items-center gap-2">
								<Text
									className="shrink text-foreground text-sm tabular-nums"
									selectable
								>
									{server.address}
								</Text>
								<Ionicons color={muted} name="copy-outline" size={14} />
							</View>
						}
					/>
				</Pressable>
				{state ? <StateRows state={state} /> : null}
				<InfoRow label="Peak (24h)" value={formatNumber(peak24h)} />
			</View>

			<SectionTitle>Players · {players.length}</SectionTitle>
			{players.length > 0 ? (
				<View className="border-border border-t">
					{players.map((player) => (
						<PlayerRow key={player.steamId} player={player} />
					))}
				</View>
			) : (
				<StateView
					empty={{
						icon: "people-outline",
						title: "No registered players on this server right now",
					}}
				/>
			)}
		</ScrollView>
	);
}
