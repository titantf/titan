import type { DailiesState } from "@hype/contracts/progression";
import { type Level, levelsAt } from "@hype/contracts/steps";
import { Button } from "@hype/ui/components/button";
import { TodoMark } from "@/components/site/section-count";
import { Timeline } from "@/components/steps/timeline";
import { qualityTextColor } from "@/lib/name-color";

import { Section } from "./section";
import { itemLine } from "./weekly-playtime-model";

type Tier = DailiesState["weekly"][number];

/**
 * The weekly 10/25/50 h rewards with the in-game hours so far (#1206). Only
 * time on titan game servers counts. A tier the hours reach is granted in
 * game at once; one that was not (e.g. open again on Monday) has a Claim
 * button here, so nobody has to join a server for it.
 */
export function WeeklyPlaytime({
	busy = false,
	claiming,
	onClaim,
	tiers,
	weeklyHours,
}: {
	/** "Claim all" is collecting these too: no second claim of the same one. */
	busy?: boolean;
	/** The tier being claimed, if any. */
	claiming?: Tier["key"] | null;
	onClaim?: (tier: Tier["key"]) => void;
	tiers: DailiesState["weekly"];
	weeklyHours: number;
}) {
	// A collected tier stays reached when the hours of the last 7 days drop.
	const { lead, levels } = levelsAt(
		tiers.map(({ hours }) => hours),
		Math.max(
			weeklyHours,
			...tiers.map(({ claimed, hours }) => (claimed ? hours : 0))
		)
	);
	const ahead = levels.findIndex(({ state }) => state === "next");
	const stops = tiers.map((tier, i) => ({
		...(levels[i] as Level),
		id: tier.key,
		over: (
			<span className="font-semibold tabular-nums">
				<TodoMark
					className="mr-1.5 align-middle"
					id={tier.key}
					kinds={["weekly-reward"]}
				/>
				{i === ahead ? `${weeklyHours} / ${tier.hours} h` : `${tier.hours} h`}
			</span>
		),
		under: (
			<>
				{tier.items.map((item) => (
					<span
						className="block font-medium"
						key={item.name}
						style={{ color: qualityTextColor(item.quality) }}
					>
						{itemLine(item)}
					</span>
				))}
				<TierStatus
					busy={busy}
					claiming={claiming ?? null}
					onClaim={onClaim}
					tier={tier}
				/>
			</>
		),
	}));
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
			<Timeline
				className="px-3 pb-3"
				label="Weekly playtime"
				lead={lead}
				noun="Tier"
				stops={stops}
			/>
		</Section>
	);
}

function TierStatus({
	busy,
	claiming,
	onClaim,
	tier,
}: {
	busy: boolean;
	claiming: Tier["key"] | null;
	onClaim?: (tier: Tier["key"]) => void;
	tier: Tier;
}) {
	if (tier.claimed) {
		return <span className="block text-muted-foreground">Collected</span>;
	}
	return tier.claimable && onClaim ? (
		<Button
			aria-label={`Claim the ${tier.hours} hour reward`}
			className="mt-1.5"
			disabled={busy || claiming !== null}
			onClick={() => onClaim(tier.key)}
			size="xs"
		>
			{claiming === tier.key ? "Claiming…" : "Claim"}
		</Button>
	) : null;
}
