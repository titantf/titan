import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useThemeColor } from "heroui-native";
import { Pressable, Text, View } from "react-native";

import { useConnect } from "@/hooks/use-connect";

export interface ServerRowData {
	address: string;
	connectUrl: string;
	live: boolean;
	map: string;
	name: string;
	players: number | null;
	region?: string;
	seeding?: boolean;
	serverId: string;
	slots: number | null;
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
	const full =
		server.players !== null &&
		server.slots !== null &&
		server.players >= server.slots;
	const count =
		server.players === null ? "offline" : `${server.players}/${server.slots}`;
	return (
		<View className="border-border flex-row items-center border-b">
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
				accessibilityLabel={`${server.name}, ${server.map || "unknown map"}, ${count}${server.seeding ? ", seeding" : ""}`}
				accessibilityRole="button"
				className="flex-1 flex-row items-center gap-3 py-3 pl-3 active:opacity-60"
				onPress={() =>
					router.push({
						params: { id: server.serverId },
						pathname: "/servers/[id]",
					})
				}
			>
				<View
					className={`h-2 w-2 rounded-full ${server.live ? "bg-foreground" : "bg-border"}`}
				/>
				<View className="flex-1">
					<Text
						className="text-foreground text-sm font-medium"
						numberOfLines={1}
					>
						{server.name}
					</Text>
					<Text className="text-muted text-xs" numberOfLines={1}>
						{[
							server.seeding ? "Seeding" : null,
							server.map,
							server.region,
							server.address,
						]
							.filter(Boolean)
							.join(" · ")}
					</Text>
				</View>
				<Text
					className={`font-mono text-sm tabular-nums ${full ? "text-muted" : "text-foreground"}`}
				>
					{count}
				</Text>
			</Pressable>
			<Pressable
				accessibilityHint="Opens Steam and connects, or shows the address to copy"
				accessibilityLabel={`Connect to ${server.name}`}
				accessibilityRole="button"
				className="px-4 py-3 active:opacity-60"
				disabled={!server.live}
				hitSlop={6}
				onPress={() => {
					connector.connect(server.connectUrl).catch(() => undefined);
				}}
			>
				<Ionicons
					color={server.live ? foreground : muted}
					name="play-circle-outline"
					size={22}
				/>
			</Pressable>
		</View>
	);
}
