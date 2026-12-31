import type { DailiesState } from "@hype/contracts/progression";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { TodoMark } from "@/components/site/section-count";
import { CountStepper } from "@/components/steps/stepper";
import { qualityTextColor } from "@/lib/name-color";

import { Section } from "./section";
import { itemLine, tierProgress } from "./weekly-playtime-model";

type TierKey = DailiesState["weekly"][number]["key"];

/**
 * The weekly 10/25/50 h rewards with the in-game hours so far (#1206). Only
 * time on titan game servers counts. A tier the hours reach is granted in
 * game at once; one that was not (e.g. open again on Monday) has a Claim
 * button here, so nobody has to join a server for it.
 */
export function WeeklyPlaytime({
	claiming,
	onClaim,
	tiers,
	weeklyHours,
}: {
	/** The tier being claimed, if any. */
	claiming?: TierKey | null;
	onClaim?: (tier: TierKey) => void;
	tiers: DailiesState["weekly"];
	weeklyHours: number;
}) {
	return (
		<Section
			action={
				<span className="font-medium text-sm tabular-nums">
					{weeklyHours} h
				</span>
			}
			description="Hours played on titan.tf game servers in the last 7 days. A reward reached while you play is added at once; one that is waiting can be claimed here, no need to join a server. You can get each reward once a week: it opens again every Monday."
			title="Weekly playtime"
		>
			<ul className="divide-y">
				{tiers.map((tier) => {
					const progress = tierProgress(tier, weeklyHours);
					return (
						<li className="space-y-2 px-3 py-2.5 text-sm" key={tier.key}>
							<div className="flex items-start justify-between gap-3">
								<span className="flex min-w-0 flex-col">
									<span>
										Play {tier.hours} hours in 7 days
										<TodoMark
											className="ml-1.5 align-middle"
											id={tier.key}
											kinds={["weekly-reward"]}
										/>
									</span>
									<span className="text-xs">
										{tier.items.map((item, i) => (
											<span key={item.name}>
												{i > 0 ? (
													<span className="text-muted-foreground"> + </span>
												) : null}
												<span
													className="font-medium"
													style={{ color: qualityTextColor(item.quality) }}
												>
													{itemLine(item)}
												</span>
											</span>
										))}
									</span>
								</span>
								<TierStatus
									claiming={claiming ?? null}
									onClaim={onClaim}
									tier={tier}
								/>
							</div>
							<div className="flex items-center gap-2">
								<CountStepper
									className="flex-1"
									label={`Play ${tier.hours} hours in 7 days`}
									max={tier.hours}
									value={progress.hours}
								/>
								<span className="w-20 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
									{progress.text}
								</span>
							</div>
						</li>
					);
				})}
			</ul>
		</Section>
	);
}

function TierStatus({
	claiming,
	onClaim,
	tier,
}: {
	claiming: TierKey | null;
	onClaim?: (tier: TierKey) => void;
	tier: DailiesState["weekly"][number];
}) {
	if (tier.claimed) {
		return <Badge>Collected</Badge>;
	}
	if (tier.claimable && onClaim) {
		return (
			<Button
				aria-label={`Claim the ${tier.hours} hour reward`}
				className="shrink-0"
				disabled={claiming !== null}
				onClick={() => onClaim(tier.key)}
				size="xs"
			>
				{claiming === tier.key ? "Claiming…" : "Claim"}
			</Button>
		);
	}
	return <Badge variant="outline">In progress</Badge>;
}
