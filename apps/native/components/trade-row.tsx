import type { TradeOffer } from "@hype/contracts/market";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { Avatar, Pill } from "@/components/ui";
import { timeAgo } from "@/lib/format";
import { describeSide, STATUS_LABEL, sidesOf } from "@/lib/trades";

export function TradeRow({ offer }: { offer: TradeOffer }) {
	const { mine, theirs } = sidesOf(offer);
	const give = describeSide(mine);
	const get = describeSide(theirs);
	return (
		<Pressable
			accessibilityHint="Opens the offer"
			accessibilityLabel={`Trade with ${theirs.user.name}. You give ${give}, you get ${get}. ${STATUS_LABEL[offer.status]}`}
			accessibilityRole="button"
			className="flex-row items-center gap-3 border-border border-b px-4 py-3 active:opacity-60"
			onPress={() =>
				router.push({ params: { id: offer.id }, pathname: "/trades/[id]" })
			}
		>
			<Avatar size={36} uri={theirs.user.avatar} />
			<View className="flex-1 gap-0.5">
				<View className="flex-row items-center gap-2">
					<Text
						className="flex-shrink font-medium text-foreground text-sm"
						numberOfLines={1}
					>
						{theirs.user.name}
					</Text>
					<Text className="text-muted text-xs">#{offer.ref}</Text>
				</View>
				<Text className="text-muted text-xs" numberOfLines={1}>
					You give {give}
				</Text>
				<Text className="text-muted text-xs" numberOfLines={1}>
					You get {get}
				</Text>
			</View>
			<View className="items-end gap-1">
				<Pill inverted={offer.status === "pending"}>
					{STATUS_LABEL[offer.status]}
				</Pill>
				<Text className="text-muted text-xs">{timeAgo(offer.createdAt)}</Text>
			</View>
		</Pressable>
	);
}
