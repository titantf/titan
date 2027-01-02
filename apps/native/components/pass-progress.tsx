import type {
	BattlepassDetail,
	BattlepassLevel,
	BattlepassProgressView,
} from "@hype/contracts/progression";
import { Text, View } from "react-native";

import { TimelineDown } from "@/components/timeline";
import { ItemThumb } from "@/components/ui";
import { formatNumber } from "@/lib/format";
import { passStage, passStops } from "@/lib/progress";

/** What one level pays, with its picture. */
function Rewards({ items }: { items: BattlepassLevel["items"] }) {
	return items.map((item) => (
		<View className="flex-row items-center gap-2" key={item.key}>
			<ItemThumb item={item} size={32} />
			<Text className="flex-1 text-muted text-xs">{item.name}</Text>
		</View>
	));
}

/** The levels of the pass down the screen, open at the player's own. */
export function PassProgress({
	detail,
	progress,
}: {
	detail: BattlepassDetail;
	progress: BattlepassProgressView;
}) {
	const { levels, maxLevel } = detail;
	if (passStage(progress, maxLevel) === "empty") {
		return (
			<Text className="px-4 text-muted text-sm">
				This battle pass has no levels yet.
			</Text>
		);
	}
	const { lead, stops } = passStops(progress, maxLevel);
	const rewards = new Map(levels.map(({ items, level }) => [level, items]));
	const xp = `${formatNumber(progress.xp)} / ${formatNumber(progress.xpPerLevel)} XP`;
	return (
		<View className="gap-2 px-4">
			<Text className="text-foreground text-sm">
				Level {Math.min(progress.level, maxLevel)} of {maxLevel}
			</Text>
			{progress.level >= maxLevel ? (
				<Text className="text-muted text-xs">Every level reached.</Text>
			) : null}
			<TimelineDown
				height={400}
				label="Battle pass levels"
				lead={lead}
				noun="Level"
				stops={stops.map((stop) => ({
					...stop,
					over: (
						<View className="flex-row items-baseline justify-between gap-2">
							<Text className="font-semibold text-foreground text-sm">
								Level {stop.mark}
							</Text>
							{stop.state === "current" ? (
								<Text className="text-foreground text-xs tabular-nums">
									{xp}
								</Text>
							) : null}
						</View>
					),
					under: <Rewards items={rewards.get(stop.mark) ?? []} />,
				}))}
			/>
		</View>
	);
}
