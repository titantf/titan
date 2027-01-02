"use client";

import type { ContractsJobRequest } from "@hype/contracts/bulk-jobs";
import type { EntryFee } from "@hype/contracts/contract-entry-fee";
import type {
	ContractsHub,
	HubClaimResult,
	HubDropResult,
	HubResult,
	HubTakeResult,
} from "@hype/contracts/contracts-hub";
import { UNTRACKED_NOTE } from "@hype/contracts/tracking-words";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useBulkStart } from "@/components/bulk-jobs/use-bulk-jobs";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { api, errorMessage } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { CONTRACTS_HUB_KEY, NEWS_KEY } from "@/lib/live/query-keys";
import { putAnswer } from "@/lib/page-answer";
import { toast } from "@/lib/toast";

import { rewardsLine } from "./hub-words";
import { entryFeeText } from "./take-words";
import type { HubActions } from "./types";

export const HUB = "/api/progression/hub";
const QUERY_KEY = CONTRACTS_HUB_KEY;

/** Where a card's pin goes: a daily contract's own store, else the contract run. */
function pinPath(hub: ContractsHub, id: string): string {
	const kind = hub.contracts.find((c) => c.id === id)?.kind;
	return kind === "quest"
		? `${HUB}/quests/${id}/pin`
		: `${HUB}/contracts/${id}/pin`;
}

/** For a press with no window to keep open: `act` has said what went wrong. */
const alreadySaid = () => undefined;

/** A card tracked or not; `path` is where its pin is saved. */
interface Pin {
	id: string;
	path: string;
	pinned: boolean;
}

/**
 * Track or untrack a contract, shown on the tap. Pinned is tracked: the
 * in-game side panel shows it (#748).
 */
function usePin() {
	const queryClient = useQueryClient();
	return useInstantSave<Pin, HubResult>({
		failed: ({ pinned }) =>
			pinned ? "The contract is not tracked" : "The contract is still tracked",
		onSaved: (_result, { pinned }) =>
			pinned
				? toast.success("Tracked", {
						description:
							"It shows on your in-game side panel, on maps where it can progress.",
					})
				: toast.success("Untracked", { description: UNTRACKED_NOTE }),
		refresh: () => {
			queryClient.invalidateQueries({ queryKey: QUERY_KEY });
		},
		save: ({ path, pinned }) => api.put<HubResult>(path, { pinned }),
		scope: ["contract-pin"],
		views: [
			instantView<ContractsHub, Pin, HubResult>({
				queryKey: QUERY_KEY,
				saved: (_hub, _pin, answer) => answer.hub,
				show: (hub, { id, pinned }) => ({
					...hub,
					contracts: hub.contracts.map((contract) =>
						contract.id === id ? { ...contract, pinned } : contract
					),
				}),
			}),
		],
	});
}

/**
 * What a player can do with the contracts of the hub, on every tab: claim,
 * drop, track, report and take. Each action answers with the hub after the
 * change, so the page shows what the server decided. Only the pin shows
 * before the answer: it costs nothing and can be undone.
 */
export function useHubActions(hub: ContractsHub): HubActions {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const [pending, setPending] = useState<string[]>([]);
	const pin = usePin();
	const startClaims = useBulkStart<ContractsJobRequest>(
		`${HUB}/contracts/claim-jobs`
	);

	/**
	 * Run one contract's request; the answer replaces the hub. A refusal is said
	 * here and passed on, for a window that keeps what was typed.
	 */
	async function act<T extends { hub: ContractsHub }>(
		id: string,
		request: Promise<T>,
		done: (result: T) => void
	) {
		setPending((list) => [...list, id]);
		try {
			const result = await request;
			await putAnswer(queryClient, QUERY_KEY, result.hub);
			done(result);
		} catch (error) {
			toast.error(errorMessage(error));
			queryClient.invalidateQueries({ queryKey: QUERY_KEY });
			throw error;
		} finally {
			setPending((list) => list.filter((one) => one !== id));
		}
	}

	const claim = (id: string) =>
		act(
			id,
			api.post<HubClaimResult>(`${HUB}/contracts/${id}/claim`),
			({ name, rewards, unpaid }) => {
				invalidateMe();
				queryClient.invalidateQueries({ queryKey: NEWS_KEY });
				if (unpaid) {
					toast.warning(`${name} closed`, { description: unpaid });
					return;
				}
				toast.success(`${name} claimed`, {
					description:
						rewards.length > 0
							? `You received ${rewardsLine(rewards)}.`
							: undefined,
				});
			}
		).catch(alreadySaid);

	/**
	 * "Claim all" is one bulk job (#1721): the server claims them one after the
	 * other, the toast shows it, and the hub is read again when it is done.
	 */
	async function claimAll(ids: string[]) {
		setPending((list) => [...list, ...ids]);
		try {
			await startClaims({ ids });
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setPending((list) => list.filter((id) => !ids.includes(id)));
		}
	}

	/**
	 * Take a contract off the board. The answer is the hub with the run on the
	 * clock. A refusal refetches the hub (the card may be gone or locked now)
	 * and is said on the card; when the card left the board, in a toast. `fee`
	 * is the entry fee the player confirmed: the server charges that or nothing.
	 */
	async function take(id: string, fee?: EntryFee): Promise<string | null> {
		setPending((list) => [...list, id]);
		try {
			const result = await api.post<HubTakeResult>(
				`${HUB}/contracts/${id}/take`,
				fee ? { fee } : undefined
			);
			await putAnswer(queryClient, QUERY_KEY, result.hub);
			if (fee) {
				invalidateMe();
			}
			toast.success(`${result.name} taken`, {
				description: `${fee ? `You paid ${entryFeeText(fee)}. ` : ""}It is on the clock. Its tasks count while you play.`,
			});
			return null;
		} catch (error) {
			const message = errorMessage(error);
			queryClient.invalidateQueries({ queryKey: QUERY_KEY }).then(() => {
				const after = queryClient.getQueryData<ContractsHub>(QUERY_KEY);
				if (!after?.contracts.some((c) => c.id === id)) {
					toast.error(message);
				}
			});
			return message;
		} finally {
			setPending((list) => list.filter((one) => one !== id));
		}
	}

	return {
		onClaim: (ids) => {
			const [first] = ids;
			return first !== undefined && ids.length === 1
				? claim(first)
				: claimAll(ids);
		},
		onDrop: (id) =>
			act(
				id,
				api.post<HubDropResult>(`${HUB}/contracts/${id}/drop`),
				({ chargedCents, name }) => {
					invalidateMe();
					toast.success(`${name} dropped`, {
						description:
							chargedCents > 0
								? `${formatCredits(chargedCents, { unit: true })} was taken from your credits.`
								: "Dropping it cost nothing.",
						icon: chargedCents > 0 ? creditsToastIcon : undefined,
					});
				}
			).catch(alreadySaid),
		// Daily contracts pin their own entry; market, side and class contracts
		// their run (#979). Each lives in its own store.
		onPin: (id, pinned) => pin.mutate({ id, path: pinPath(hub, id), pinned }),
		onReport: (id, body) =>
			act(id, api.post<HubResult>(`${HUB}/quests/${id}/report`, body), () =>
				toast.success("Report sent", {
					description: "Staff see it in the reported contracts list.",
				})
			),
		onTake: take,
		pending,
	};
}
