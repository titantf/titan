import type { WeeklyPlaytimeTier } from "@hype/contracts/progression";
import { levelsAt } from "@hype/contracts/steps";
import { Button } from "heroui-native/button";
import { Text, View } from "react-native";

import { Timeline } from "@/components/timeline";
import { weeklyTierView } from "@/lib/dailies";

/** The weekly playtime rewards on one line, and Claim under one that waits. */
export function WeeklyPlaytime({
	claiming,
	onClaim,
	tiers,
	weeklyHours,
}: {
	claiming: boolean;
	onClaim: (key: WeeklyPlaytimeTier["key"]) => void;
	tiers: readonly WeeklyPlaytimeTier[];
	weeklyHours: number;
}) {
	const { lead, levels } = levelsAt(
		tiers.map(({ hours }) => hours),
		weeklyHours
	);
	return (
		<Timeline
			label="Weekly playtime"
			lead={lead}
			noun="Reward"
			stops={tiers.flatMap((tier, i) => {
				const level = levels[i];
				const view = weeklyTierView(tier, weeklyHours);
				return level
					? [
							{
								...level,
								id: tier.key,
								over: (
									<Text className="font-semibold text-foreground">
										{tier.hours}h
									</Text>
								),
								under: (
									<>
										<View
											accessibilityLabel={`${view.label}. Reward: ${tier.reward}`}
											accessible
											className="items-center"
										>
											<Text className="text-center text-foreground text-xs">
												{tier.reward}
											</Text>
											<Text className="text-muted text-xs tabular-nums">
												{view.text}
											</Text>
										</View>
										{view.claim ? (
											<Button
												accessibilityLabel={`Claim ${tier.reward} for ${tier.hours} hours played`}
												isDisabled={claiming}
												onPress={() => onClaim(tier.key)}
												size="sm"
											>
												<Button.Label>Claim</Button.Label>
											</Button>
										) : null}
									</>
								),
							},
						]
					: [];
			})}
		/>
	);
}
