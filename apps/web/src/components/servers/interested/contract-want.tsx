"use client";

import { interestedKey } from "@hype/contracts/interested-limits";
import { useMemo } from "react";

import {
	contractNeeds,
	type PlacedContract,
} from "@/components/servers/challenge-now/challenge-model";
import { useChallengeTargets } from "@/components/servers/challenge-now/use-challenge";
import { nobodyYet } from "@/components/servers/interested/interested-model";
import { useInterestedList } from "@/components/servers/interested/use-interested";
import { WantLine } from "@/components/servers/interested/want-block";
import { WantLoading } from "@/components/servers/interested/want-loading";

/**
 * "I want to play this" on a contract (#2202): a daily, group, market, side or
 * class contract, a campaign's step or the community's goal. A page has many of
 * them, so they all read the one list of the Play page. Nothing shows for a
 * contract that is done or that none of our servers can run.
 */
export function ContractWant({
	className,
	contract,
	id,
	title,
}: {
	className?: string;
	contract: PlacedContract;
	/** What the website knows it by (`HubContract.wantId`). */
	id: string;
	title: string;
}) {
	const targets = useChallengeTargets();
	const list = useInterestedList();
	const needed = useMemo(
		() => contractNeeds(contract, targets.data),
		[contract, targets.data]
	);
	if (targets.isPending || list.isPending) {
		return <WantLoading className={className} look="contract" />;
	}
	if (needed === null || !list.data) {
		return null;
	}
	const target = interestedKey({ contractId: id, kind: "contract" });
	const state =
		list.data.items.find((item) => item.target === target) ??
		nobodyYet({ map: "", needed, note: "", target, title }, "contract");
	return <WantLine className={className} state={state} />;
}
