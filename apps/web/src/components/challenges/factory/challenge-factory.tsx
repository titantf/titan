"use client";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

import type { FactoryOptions } from "../types";
import { CreateChallengeForm } from "./challenge-form";
import { PackList } from "./pack-list";
import { RewardLimitForm } from "./reward-limit-form";
import { CreateSetForm } from "./set-form";
import { OPTIONS_KEY, Panel } from "./shared";

export function ChallengeFactory({ initial }: { initial: FactoryOptions }) {
	const options = useQuery({
		initialData: initial,
		queryFn: () => api.get<FactoryOptions>("/api/challenges/factory"),
		queryKey: OPTIONS_KEY,
	}).data;
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
			<Panel
				description="A campaign holds a set of contracts. Create the campaign first, then its contracts."
				title="Create a campaign"
			>
				<CreateSetForm options={options} />
			</Panel>
			<Panel
				description="A campaign can hold many contracts. Ideally, do not exceed 10."
				title="Create a contract"
			>
				<CreateChallengeForm options={options} />
			</Panel>
			{options.rewardLimits ? (
				<div className="min-w-0 lg:col-span-2">
					<Panel
						description="How many finished contracts pay a player. A contract finished over the limit counts as done but pays nothing, also not later. Campaign bonuses, quests and the community goal are not limited. Days start at 00:00 UTC, weeks on Monday."
						title="Reward limit"
					>
						<RewardLimitForm limits={options.rewardLimits} />
					</Panel>
				</div>
			) : null}
			<div className="min-w-0 lg:col-span-2">
				<Panel
					description={
						options.isRoot
							? "All campaigns. Root campaigns are created disabled: switch them on when ready."
							: "Campaigns you host."
					}
					title="Campaigns"
				>
					<PackList options={options} />
				</Panel>
			</div>
		</div>
	);
}
