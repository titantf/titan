import type { OfferSide, TradeOffer } from "@hype/contracts/market";
import { Pressable, Text, View } from "react-native";

import { CurrencyAmount } from "@/components/currency-amount";
import { Avatar, Pill } from "@/components/ui";
import { useNow } from "@/hooks/use-now";
import { plural, timeAgo } from "@/lib/format";
import { openScreen } from "@/lib/navigate";
import { describeSide, STATUS_LABEL, sidesOf } from "@/lib/trades";

/** One side of the offer: "You give 2 items", then its credits and gems. */
function SideLine({ side, title }: { side: OfferSide; title: string }) {
	const empty = side.items.length === 0 && side.credits <= 0 && side.gems <= 0;
	return (
		<View className="flex-row flex-wrap items-center gap-x-1.5">
			<Text className="text-muted text-xs">
				{title}
				{side.items.length > 0 ? ` ${plural(side.items.length, "item")}` : ""}
				{empty ? " nothing" : ""}
			</Text>
			{side.credits > 0 ? (
				<CurrencyAmount amount={side.credits} currency="credits" />
			) : null}
			{side.gems > 0 ? (
				<CurrencyAmount amount={side.gems} currency="gems" />
			) : null}
		</View>
	);
}

export function TradeRow({ offer }: { offer: TradeOffer }) {
	const now = useNow();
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
				openScreen({ params: { id: offer.id }, pathname: "/trades/[id]" })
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
				<SideLine side={mine} title="You give" />
				<SideLine side={theirs} title="You get" />
			</View>
			<View className="items-end gap-1">
				<Pill inverted={offer.status === "pending"}>
					{STATUS_LABEL[offer.status]}
				</Pill>
				<Text className="text-muted text-xs">
					{timeAgo(offer.createdAt, now)}
				</Text>
			</View>
		</Pressable>
	);
}
