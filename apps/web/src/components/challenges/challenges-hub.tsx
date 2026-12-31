"use client";

import { searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { RememberedList } from "@/components/site/remembered-list";
import { StaleNote } from "@/components/site/stale-note";
import { newFirst, useSectionVisit } from "@/hooks/use-news";
import { api } from "@/lib/api-client";
import { CHALLENGES_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { CampaignFilterBar } from "./campaign/campaign-filter-bar";
import {
	activeFilterCount,
	applyFilters,
	type CampaignFilters,
	filterParams,
	groupNames,
	NO_FILTERS,
	REMEMBERED_PARAMS,
	readFilters,
} from "./campaign/campaign-filters";
import type { BoardCampaign } from "./campaign/campaign-leaderboard";
import { CampaignLocks } from "./campaign/campaign-lock-line";
import {
	campaignsOf,
	endingFirst,
	playableFirst,
} from "./campaign/campaign-model";
import { CampaignView } from "./campaign/campaign-view";
import { RewardLimitNote } from "./campaign/reward-limit-note";
import { ChallengesFaq } from "./faq";
import type { ActivationResult, Hub } from "./types";
import { errorMessage } from "./utils";

/* The dialog and the sheet are chunks of their own, loaded on first open. */
const EventCodeDialog = dynamic(
	() => import("./event-code-dialog").then((m) => m.EventCodeDialog),
	{ ssr: false }
);
const CampaignLeaderboard = dynamic(
	() =>
		import("./campaign/campaign-leaderboard").then(
			(m) => m.CampaignLeaderboard
		),
	{ ssr: false }
);

type Params = Readonly<Record<string, string | null>>;

/** The address with some params changed. */
function addressWith(changes: Params): string {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(changes)) {
		if (value) {
			url.searchParams.set(key, value);
		} else {
			url.searchParams.delete(key);
		}
	}
	return `${url.pathname}${url.search}`;
}

/** Changes params of the address bar in place (no server round trip). */
const replaceParams = (changes: Params) =>
	window.history.replaceState(null, "", addressWith(changes));

/** The same as a step of its own, so Back undoes it. */
function pushParams(changes: Params) {
	const next = addressWith(changes);
	if (next !== `${window.location.pathname}${window.location.search}`) {
		window.history.pushState(null, "", next);
	}
}

/**
 * The Campaign tab (titan#1329): the campaign list and the campaigns
 * side by side. Live campaigns start on their own (event ones once their
 * code is redeemed), so there is nothing to accept here. The search, the
 * filters and the sort (#1686) and the campaign in view (`?set=`) live in the
 * URL, so a reload, Back and a shared link keep them.
 */
export function ChallengesHub({
	initial,
	initialCode,
}: {
	initial: Hub;
	initialCode?: string;
}) {
	const queryClient = useQueryClient();
	const hub = useQuery({
		initialData: initial,
		queryFn: () => api.get<Hub>("/api/challenges/hub"),
		queryKey: CHALLENGES_HUB_KEY,
		// Servers sync progress once per minute; live hints bring it sooner.
		refetchInterval: livePoll(60_000),
	});
	const { data } = hub;
	// The server's clock, fresh with every poll: the page counts in days and hours.
	const nowMs = useMemo(() => new Date(data.now).getTime(), [data.now]);
	const params = useSearchParams();
	const filters = useMemo(() => readFilters(params), [params]);
	const { q: query, show, sort } = filters;
	const setId = params.get("set");
	const address = params.toString();
	const asked = useMemo(
		() => ({ id: setId, query: address }),
		[address, setId]
	);
	/** The campaign whose leaderboard opened last. */
	const [board, setBoard] = useState<BoardCampaign | null>(null);
	const [boardOpen, setBoardOpen] = useState(false);
	const openBoard = useCallback((campaign: BoardCampaign) => {
		setBoard(campaign);
		setBoardOpen(true);
	}, []);
	const [codeOpen, setCodeOpen] = useState(false);
	const codeOpened = useOpenedOnce(codeOpen);

	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: CHALLENGES_HUB_KEY });

	const redeem = useMutation({
		mutationFn: (code: string) =>
			api.post<ActivationResult>("/api/challenges/redeem", { code }),
		onError: (error) => toast.error(errorMessage(error)),
		// A code from the address bar is used once: a reload does not redeem it again.
		onSettled: () => replaceParams({ code: null }),
		onSuccess: (result) => {
			setCodeOpen(false);
			toast.success("Event code redeemed", {
				description: `${result.setName} is live. Good luck!`,
			});
			// No filter may hide the campaign the code just opened.
			replaceParams({ ...filterParams(NO_FILTERS), set: result.setId });
			refresh();
		},
	});

	// Legacy /challenges?code=XYZ auto-redeems the event code once.
	const redeemedFromUrl = useRef(false);
	useEffect(() => {
		if (initialCode && !redeemedFromUrl.current) {
			redeemedFromUrl.current = true;
			redeem.mutate(initialCode);
		}
	}, [initialCode, redeem]);

	const words = searchWords(query);
	const newIds = useSectionVisit("campaign");
	const names = useMemo(() => groupNames(data), [data]);
	const filtered = useMemo(
		() => applyFilters(data, filters, nowMs),
		[data, filters, nowMs]
	);
	const flat = sort !== NO_FILTERS.sort;
	// One about to end leads, then new campaigns, and the groups that hold them
	// (#1559), but one to play comes first. An order that the player chose stays as it is.
	const groups = useMemo(() => {
		if (flat) {
			return filtered.groups;
		}
		const sorted = filtered.groups.map((group) => ({
			...group,
			sets: newFirst(group.sets, (set) => newIds.has(set.id)),
		}));
		const fresh = newFirst(sorted, ({ sets }) =>
			sets.some((set) => newIds.has(set.id))
		);
		return playableFirst(endingFirst(fresh, nowMs));
	}, [flat, newIds, filtered.groups, nowMs]);
	const campaigns = useMemo(() => campaignsOf(groups, show), [groups, show]);
	const changeFilters = (next: CampaignFilters) =>
		pushParams({
			...filterParams(next),
			// Another list opens its own first campaign.
			...(next.show === show ? null : { set: null }),
		});

	return (
		<>
			<RememberedList
				choices={REMEMBERED_PARAMS}
				className="block"
				linkedBy="set code q"
				name="campaign"
			>
				<div className="space-y-4">
					<CampaignFilterBar
						action={
							<Button
								onClick={() => setCodeOpen(true)}
								size="sm"
								variant="outline"
							>
								<TicketIcon aria-hidden="true" />
								Redeem event code
							</Button>
						}
						filters={filters}
						names={names}
						onChange={changeFilters}
						result={filtered}
					/>
					<StaleNote query={hub} what="Your progress" />
					<RewardLimitNote allowance={data.rewardLimit} nowMs={nowMs} />
					<CampaignLocks hub={data}>
						<CampaignView
							asked={asked}
							campaigns={campaigns}
							faq={<ChallengesFaq />}
							filtered={words.length > 0 || activeFilterCount(filters) > 0}
							flat={flat}
							groups={groups}
							newIds={newIds}
							nowMs={nowMs}
							onLeaderboard={openBoard}
							query={query}
							show={show}
							words={words}
						/>
					</CampaignLocks>
				</div>
			</RememberedList>

			{board ? (
				<CampaignLeaderboard
					campaign={board}
					onClose={() => setBoardOpen(false)}
					open={boardOpen}
				/>
			) : null}
			{codeOpened ? (
				<EventCodeDialog
					onOpenChange={setCodeOpen}
					onRedeem={(code) => redeem.mutate(code)}
					open={codeOpen}
					pending={redeem.isPending}
				/>
			) : null}
		</>
	);
}
