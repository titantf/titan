import { PET_FOODS } from "@hype/contracts/pets/care";
import {
	EXPEDITION_LEVEL_RULES,
	type ExpeditionPlace,
} from "@hype/contracts/pets/expeditions";
import type { ReactNode } from "react";

import { formatCreditsFull } from "@/lib/format";

import { chanceText, type TripPlan } from "./expedition-words";

function Row({
	failed,
	good,
	label,
}: {
	failed: ReactNode;
	good: ReactNode;
	label: string;
}) {
	return (
		<tr className="border-border/60 border-t">
			<th className="py-1.5 pr-2 text-left font-normal" scope="row">
				{label}
			</th>
			<td className="px-2 py-1.5 text-right tabular-nums">{good}</td>
			<td className="py-1.5 pl-2 text-right text-muted-foreground tabular-nums">
				{failed}
			</td>
		</tr>
	);
}

/** The chance and everything a trip can bring, before it is sent. */
export function TripOutlook({
	place,
	plan,
}: {
	place: ExpeditionPlace;
	plan: TripPlan;
}) {
	const { chancePct, egg, failed, good } = plan;
	return (
		<div className="space-y-2 rounded-xl bg-tint p-3">
			<p className="font-semibold" role="status">
				{chancePct === null
					? "Pick a pet to see the chance"
					: `${chancePct}% chance that it goes well`}
			</p>
			<table className="w-full text-sm">
				<thead>
					<tr className="text-muted-foreground text-xs">
						<th className="pb-1 text-left font-medium" scope="col">
							You get
						</th>
						<th className="px-2 pb-1 text-right font-medium" scope="col">
							Goes well
						</th>
						<th className="pb-1 pl-2 text-right font-medium" scope="col">
							Does not
						</th>
					</tr>
				</thead>
				<tbody>
					<Row
						failed={formatCreditsFull(failed.credits)}
						good={formatCreditsFull(good.credits)}
						label="Credits"
					/>
					<Row failed={failed.xp} good={good.xp} label="Pet XP, for each pet" />
					<Row
						failed={chanceText(failed.food)}
						good={chanceText(good.food)}
						label={PET_FOODS[place.food].name}
					/>
					<Row
						failed="None"
						good={egg > 0 ? chanceText(egg) : "None"}
						label="Pet Egg"
					/>
				</tbody>
			</table>
			<p className="text-muted-foreground text-xs">
				{EXPEDITION_LEVEL_RULES[place.level].name} map
				{place.daily
					? ", open only today: food and eggs are found here twice as often"
					: ""}
				. You can find one egg a day this way
				{egg > 0 ? "" : ", and you have the one of that day"}.
			</p>
		</div>
	);
}
