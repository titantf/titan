"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { Num } from "@/components/core/num";
import { GAMES } from "./games";
import { BONUS_ONE_IN, describeRewards, REWARD_TIERS } from "./rules/rewards";
import { type DailyWeek, GAME_IDS } from "./types";

/** "8 to 12" or "150". */
const range = ([min, max]: readonly [number, number]) =>
	min === max ? String(min) : `${min} to ${max}`;

/**
 * Every reward of every game, and how often the extras turn up. The same
 * tables the server pays from, so the page cannot promise something else.
 */
export function RewardsDialog({ week }: { week: DailyWeek }) {
	return (
		<Dialog>
			<DialogTrigger render={<Button variant="outline" />}>
				Rewards and odds
			</DialogTrigger>
			<DialogContent className="sm:max-w-xl">
				<DialogHeader>
					<DialogTitle>Rewards and odds</DialogTitle>
					<DialogDescription>
						Daily Games are free. A coin comes from signing in, never from
						credits, and every play pays something. Nothing here can be bought
						or staked.
					</DialogDescription>
				</DialogHeader>
				<div className="space-y-5">
					{GAME_IDS.map((id) => (
						<section aria-labelledby={`rewards-${id}`} key={id}>
							<h3 className="font-semibold text-sm" id={`rewards-${id}`}>
								{GAMES[id].name}
							</h3>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Result</TableHead>
										<TableHead className="w-28 text-right">Gems</TableHead>
										<TableHead className="w-20 text-right">XP</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{REWARD_TIERS[id].map((tier) => (
										<TableRow key={tier.label}>
											<TableCell>{tier.label}</TableCell>
											<TableCell className="text-right tabular-nums">
												{range(tier.gems)}
											</TableCell>
											<TableCell className="text-right tabular-nums">
												<Num value={tier.xp} />
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
						</section>
					))}
					<section aria-labelledby="rewards-extras" className="space-y-1.5">
						<h3 className="font-semibold text-sm" id="rewards-extras">
							Extras
						</h3>
						<ul className="list-disc space-y-1 pl-5 text-sm">
							<li>
								Any play, whatever the result: 1 in {BONUS_ONE_IN.expPack} also
								gives an EXP Pack (Small), and 1 in {BONUS_ONE_IN.cosmetic} a
								cosmetic.
							</li>
							<li>
								The 7th stamp of a week: {describeRewards(week.bonus)}, and 1 in{" "}
								{week.bonusCosmeticOneIn} a cosmetic.
							</li>
							<li>
								The server picks every result and every reward. Your browser
								only sends your choice.
							</li>
						</ul>
					</section>
				</div>
				<DialogFooter showCloseButton />
			</DialogContent>
		</Dialog>
	);
}
