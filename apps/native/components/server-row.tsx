import Ionicons from "@expo/vector-icons/Ionicons";
import { useThemeColor } from "heroui-native/hooks";
import { Pressable, Text, View } from "react-native";

import { useConnect } from "@/hooks/use-connect";
import { openScreen } from "@/lib/navigate";

export interface ServerRowData {
	address: string;
	connectUrl: string;
	dailyRaid?: boolean;
	/** What it is without a count; "unknown" may still be joined. */
	down?: "offline" | "unknown";
	live: boolean;
	/** Asks for a password. */
	locked?: boolean;
	map: string;
	name: string;
	/** Under the count: "Full", "Last 2 for Titan+". */
	note?: string;
	players: number | null;
	region?: string;
	/** Mission, wave and round. */
	run?: string;
	seeding?: boolean;
	serverId: string;
	slots: number | null;
}

/** The line under the name. A server without a name shows its address there. */
function placeLine(server: ServerRowData, extras: string[]) {
	const address = server.address === server.name ? "" : server.address;
	return [...extras, server.map, server.region, address]
		.filter(Boolean)
		.join(" · ");
}

/** Server line: tap opens details, the play button connects via Steam. */
export function ServerRow({
	favorite,
	onToggleFavorite,
	server,
}: {
	favorite?: boolean;
	onToggleFavorite?: () => void;
	server: ServerRowData;
}) {
	const foreground = useThemeColor("foreground");
	const muted = useThemeColor("muted");
	const connector = useConnect();
	const count =
		server.players === null
			? (server.down ?? "offline")
			: `${server.players}/${server.slots}`;
	const joinable = server.live || server.down === "unknown";
	const { note, run } = server;
	const full = note === "Full";
	const extras = [
		server.locked ? "Password" : "",
		server.dailyRaid ? "Daily raid 2X" : "",
		server.seeding ? "Seeding +50% XP" : "",
	].filter(Boolean);
	const place = placeLine(server, extras);
	return (
		<View className="flex-row items-center border-border border-b">
			{onToggleFavorite ? (
				<Pressable
					accessibilityLabel={
						favorite ? `Unfavourite ${server.name}` : `Favourite ${server.name}`
					}
					accessibilityRole="button"
					accessibilityState={{ selected: favorite }}
					className="py-3 pr-1 pl-4 active:opacity-60"
					hitSlop={6}
					onPress={onToggleFavorite}
				>
					<Ionicons
						color={favorite ? foreground : muted}
						name={favorite ? "star" : "star-outline"}
						size={18}
					/>
				</Pressable>
			) : null}
			<Pressable
				accessibilityHint="Shows players and server details"
				accessibilityLabel={[
					server.name,
					server.map || "unknown map",
					count,
					note,
					run,
					...extras,
				]
					.filter(Boolean)
					.join(", ")}
				accessibilityRole="button"
				className="flex-1 flex-row items-center gap-3 py-3 pl-3 active:opacity-60"
				onPress={() =>
					openScreen({
						params: { id: server.serverId },
						pathname: "/servers/[id]",
					})
				}
			>
				<View
					className={`h-2 w-2 rounded-full ${server.live ? "bg-foreground" : "bg-muted"}`}
				/>
				<View className="flex-1">
					<Text
						className="font-medium text-foreground text-sm"
						numberOfLines={1}
					>
						{server.name}
					</Text>
					{place ? (
						<Text className="text-muted text-xs" numberOfLines={1}>
							{place}
						</Text>
					) : null}
					{run ? (
						<Text className="text-muted text-xs" numberOfLines={1}>
							{run}
						</Text>
					) : null}
				</View>
				<View className="items-end">
					<Text
						className={`text-sm tabular-nums ${full ? "text-muted" : "text-foreground"}`}
					>
						{count}
					</Text>
					{note ? <Text className="text-muted text-xs">{note}</Text> : null}
				</View>
			</Pressable>
			<Pressable
				accessibilityHint="Opens Steam and connects, or shows the address to copy"
				accessibilityLabel={`Connect to ${server.name}`}
				accessibilityRole="button"
				className="px-4 py-3 active:opacity-60"
				disabled={!joinable}
				hitSlop={6}
				onPress={() => {
					connector.connect(server.connectUrl).catch(() => undefined);
				}}
			>
				<Ionicons
					color={joinable ? foreground : muted}
					name="play-circle-outline"
					size={22}
				/>
			</Pressable>
		</View>
	);
}
