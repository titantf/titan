"use client";

import { ChallengeContractButton } from "@/components/servers/challenge-now/challenge-button";
import { ContractWant } from "@/components/servers/interested/want-later";

import { stepContract } from "../challenge-place";
import type { Campaign, CampaignStep } from "./campaign-model";

/**
 * What a player can do with a step, in its preview. A file of its own: the
 * server and ping code behind the button loads when a step first opens.
 */
export function StepActions({
	set,
	step,
}: {
	set: Campaign["set"];
	step: CampaignStep;
}) {
	const shared = {
		contract: stepContract(set, step),
		title: step.challenge.name ?? set.name,
	};
	return (
		<>
			<ChallengeContractButton {...shared} />
			<ContractWant {...shared} id={step.challenge.id} />
		</>
	);
}
