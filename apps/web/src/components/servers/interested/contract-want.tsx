"use client";

import { interestedKey } from "@hype/contracts/interested-limits";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useMemo } from "react";

import {
	contractNeeds,
	type PlacedContract,
} from "../challenge-now/challenge-model";
import { useChallengeTargets } from "../challenge-now/use-challenge";
import { nobodyYet } from "./interested-model";
import { useInterestedList } from "./use-interested";
import { WantLine } from "./want-block";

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
	if (contract.tasks.length === 0) {
		return null;
	}
	if (targets.isPending || list.isPending) {
		return <Skeleton className={cn("h-9 w-40 rounded-lg", className)} />;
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
