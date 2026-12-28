import type {
	PlayerSeasonsResponse,
	SeasonBadgeDto,
} from "@hype/contracts/progression";
import { Badge } from "@hype/ui/components/badge";
import { Progress } from "@hype/ui/components/progress";
import { MedalIcon, TrophyIcon } from "lucide-react";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { formatNumber } from "@/lib/format";

const isPlacement = (b: SeasonBadgeDto) => b.kind.startsWith("top");

/** On a profile: the current season level and the season badges. */
export function SeasonProfileCard({ data }: { data: PlayerSeasonsResponse }) {
	const { current } = data;
	const standing = current?.standing ?? null;
	if (!current && data.badges.length === 0) {
		return null;
	}
	return (
		<section
			aria-labelledby="profile-season-title"
			className="space-y-3 rounded-xl bg-tint p-4"
		>
			<div className="flex items-center justify-between gap-2">
				<h2 className="font-medium text-sm" id="profile-season-title">
					{current ? current.season.name : "Seasons"}
				</h2>
				<Link
					className="text-muted-foreground text-xs hover:text-foreground hover:underline"
					href="/leaderboards/seasons"
				>
					Leaderboard
				</Link>
			</div>
			{current ? (
				<div className="space-y-1.5">
					<div className="flex items-baseline justify-between text-sm">
						<span>
							Season level{" "}
							<span className="font-semibold tabular-nums">
								{standing?.level ?? 1}
							</span>
						</span>
						<span className="text-muted-foreground text-xs tabular-nums">
							{standing ? (
								<>
									{standing.rank >= 1
										? `#${formatNumber(standing.rank)} · `
										: null}
									<CurrencyAmount amount={standing.xp} currency="xp" />
								</>
							) : (
								"No season XP yet"
							)}
						</span>
					</div>
					<Progress
						aria-label="Season level progress"
						value={
							standing
								? Math.min(
										100,
										(standing.xpIntoLevel / standing.xpForNextLevel) * 100
									)
								: 0
						}
					/>
				</div>
			) : null}
			{data.badges.length > 0 ? (
				<ul aria-label="Season badges" className="flex flex-wrap gap-1.5">
					{data.badges.map((b) => (
						<li key={`${b.season}:${b.kind}`}>
							<Badge variant={isPlacement(b) ? "default" : "outline"}>
								{isPlacement(b) ? (
									<TrophyIcon aria-hidden />
								) : (
									<MedalIcon aria-hidden />
								)}
								{b.label}
							</Badge>
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}
