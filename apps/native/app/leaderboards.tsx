import type { OverallRow } from "@hype/contracts/stats";
import { FlatList, Text, View } from "react-native";
import { NewHere } from "@/components/new-mark";
import { Avatar, LinkRow, Refresh, StateView } from "@/components/ui";
import { useApi } from "@/hooks/use-api";
import { formatNumber, formatNumberFull, plural } from "@/lib/format";
import { openTarget } from "@/lib/navigate";

// A crash in this screen keeps the header / tab bar and offers "Go home".
export { ErrorFallback as ErrorBoundary } from "@/components/error-fallback";

function Row({ row }: { row: OverallRow }) {
	return (
		<View className="flex-row items-center gap-3 border-border border-b px-4 py-3">
			<Text className="min-w-7 text-right text-muted text-sm tabular-nums">
				{row.rank}
			</Text>
			<Avatar size={32} uri={row.player.avatar} />
			<View className="flex-1">
				<Text className="font-medium text-foreground text-sm" numberOfLines={1}>
					{row.player.name}
				</Text>
				<Text className="text-muted text-xs">
					{/* A level counts from the last rebirth: without them the order looks wrong. */}
					Level {row.level}
					{row.rebirths ? ` · ${plural(row.rebirths, "rebirth")}` : ""} ·{" "}
					{formatNumber(row.kills)} kills · KDR {row.kdr.toFixed(2)}
				</Text>
			</View>
			<Text
				accessibilityLabel={`Score ${formatNumberFull(row.score)}`}
				className="font-semibold text-foreground text-sm tabular-nums"
				numberOfLines={1}
			>
				{formatNumber(row.score)}
			</Text>
		</View>
	);
}

export default function LeaderboardsScreen() {
	// `items` (standard list shape); `rows` from older API builds.
	const board = useApi<{ items?: OverallRow[]; rows?: OverallRow[] }>(
		"/api/stats/leaderboards/overall",
		{ limit: 100 }
	);
	return (
		<FlatList
			className="flex-1 bg-background"
			data={board.data?.items ?? board.data?.rows ?? []}
			keyExtractor={(item) => item.player.steamId}
			ListEmptyComponent={
				<StateView
					empty={{ icon: "trophy-outline", title: "No players ranked yet" }}
					error={board.error}
					loading={board.loading}
					onRetry={board.refresh}
				/>
			}
			ListHeaderComponent={
				<View>
					<LinkRow
						external
						icon="trophy-outline"
						label="Mann vs. Machine records"
						onPress={() =>
							openTarget({ path: "/leaderboards/missions", type: "web" })
						}
					/>
					<View className="flex-row items-center gap-2 px-4 pt-4 pb-2">
						<Text className="shrink text-muted text-xs">
							Career: top players by all the XP they earned
						</Text>
						<NewHere page="/leaderboards/career" />
					</View>
				</View>
			}
			refreshControl={
				<Refresh onRefresh={board.refresh} refreshing={board.refreshing} />
			}
			renderItem={({ item }) => <Row row={item} />}
		/>
	);
}
