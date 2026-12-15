"use client";

import type {
	ContractsHub,
	HubClaimResult,
	HubDropResult,
	HubPackResult,
	HubResult,
} from "@hype/contracts/contracts-hub";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { api, errorMessage } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { ContractsHubView } from "./contracts-hub-view";
import { filterHref } from "./hub-url";
import { rewardsLine } from "./hub-words";
import type { HubActions, HubFilter } from "./types";

const HUB = "/api/progression/hub";
const QUERY_KEY = CONTRACTS_HUB_KEY;

/**
 * The contracts hub on live data: the first answer comes with the page, then
 * the hub refetches every minute and on focus (progress arrives from the game
 * servers). Every action answers with the hub after the change, so the page
 * shows what the server decided, never a guess.
 */
export function ContractsHubPage({
	initial,
	initialFilter,
}: {
	initial: ContractsHub;
	initialFilter: HubFilter;
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [filter, setFilter] = useState(initialFilter);
	const [pending, setPending] = useState<string[]>([]);
	const { data: hub } = useQuery({
		initialData: initial,
		queryFn: () => api.get<ContractsHub>(HUB),
		queryKey: QUERY_KEY,
		refetchInterval: livePoll(60_000),
		refetchOnWindowFocus: true,
	});

	/** Run one request per id; each answer replaces the hub. */
	async function act<T extends { hub: ContractsHub }>(
		ids: string[],
		request: (id: string) => Promise<T>,
		done: (results: T[]) => void
	) {
		setPending((list) => [...list, ...ids]);
		const results: T[] = [];
		try {
			for (const id of ids) {
				// biome-ignore lint/performance/noAwaitInLoops: one claim at a time, each answer is the new hub
				const result = await request(id);
				queryClient.setQueryData(QUERY_KEY, result.hub);
				results.push(result);
			}
		} catch (error) {
			toast.error(errorMessage(error));
			await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
		} finally {
			setPending((list) => list.filter((id) => !ids.includes(id)));
			if (results.length > 0) {
				done(results);
			}
		}
	}

	const actions: HubActions = {
		onClaim: (ids) =>
			act(
				ids,
				(id) => api.post<HubClaimResult>(`${HUB}/contracts/${id}/claim`),
				(results) => {
					invalidateMe();
					const rewards = results.flatMap((r) => r.rewards);
					toast.success(
						results.length === 1
							? `${results[0]?.name} claimed`
							: "Rewards claimed",
						{
							description:
								rewards.length > 0
									? `You received ${rewardsLine(rewards)}.`
									: undefined,
						}
					);
				}
			),
		onDrop: (id) =>
			hub.contracts.find((c) => c.id === id)?.kind === "challenge"
				? act(
						[id],
						(one) => api.post<HubPackResult>(`${HUB}/challenges/${one}/drop`),
						([result]) =>
							toast.success(`${result?.name} dropped`, {
								description:
									"Your progress is kept. Start it again to carry on.",
							})
					)
				: act(
						[id],
						(one) => api.post<HubDropResult>(`${HUB}/contracts/${one}/drop`),
						([result]) => {
							invalidateMe();
							toast.success(`${result?.name} dropped`, {
								description:
									(result?.chargedCents ?? 0) > 0
										? `${formatCredits(result?.chargedCents ?? 0, { unit: true })} was taken from your credits.`
										: "Dropping it cost nothing.",
								icon:
									(result?.chargedCents ?? 0) > 0
										? creditsToastIcon
										: undefined,
							});
						}
					),
		onPin: (id, pinned) =>
			act(
				[id],
				(one) => api.put<HubResult>(`${HUB}/quests/${one}/pin`, { pinned }),
				() => undefined
			),
		onStart: (id) =>
			act(
				[id],
				(one) => api.post<HubPackResult>(`${HUB}/challenges/${one}/start`),
				([result]) =>
					toast.success(
						result?.status === "reenabled"
							? `${result?.name} resumed`
							: `${result?.name} started`,
						{
							description:
								"Every challenge in it counts while you play on Titan.",
						}
					)
			),
		onReport: (id, body) =>
			act(
				[id],
				(one) => api.post<HubResult>(`${HUB}/quests/${one}/report`, body),
				() =>
					toast.success("Report sent", {
						description: "Staff see it in the reported quests list.",
					})
			),
		pending,
	};

	return (
		<ContractsHubView
			actions={actions}
			filter={filter}
			hub={hub}
			onFilterChange={(next) => {
				setFilter(next);
				router.replace(filterHref(next) as Route, { scroll: false });
			}}
		/>
	);
}
