"use client";

import { searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TicketIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { newFirst, useSectionVisit } from "@/hooks/use-news";
import { api } from "@/lib/api-client";
import { CHALLENGES_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { groupsOf, pickCampaign, showOf } from "./campaign/campaign-model";
import { CampaignView, ShowSwitch } from "./campaign/campaign-view";
import { ChallengesFaq } from "./faq";
import { searchHub } from "./hub-search";
import type { LeaderboardTarget } from "./leaderboard-dialog";
import type { ActivationResult, Hub } from "./types";
import { errorMessage } from "./utils";

/* Both dialogs are chunks of their own, loaded on first open. */
const EventCodeDialog = dynamic(
	() => import("./event-code-dialog").then((m) => m.EventCodeDialog),
	{ ssr: false }
);
const LeaderboardDialog = dynamic(
	() => import("./leaderboard-dialog").then((m) => m.LeaderboardDialog),
	{ ssr: false }
);

/** Changes some params of the address bar in place (no server round trip). */
function replaceParams(changes: Readonly<Record<string, string | null>>) {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(changes)) {
		if (value) {
			url.searchParams.set(key, value);
		} else {
			url.searchParams.delete(key);
		}
	}
	window.history.replaceState(null, "", `${url.pathname}${url.search}`);
}

/**
 * The Campaign tab (titan#1329): the campaign list and the open campaign
 * side by side. Live campaigns start on their own (event ones once their
 * code is redeemed), so there is nothing to accept here. The switch
 * (`?show=`) and the open campaign (`?set=`) live in the URL, so a reload,
 * Back and a shared link keep them. `query` (`?q=`) keeps the campaigns whose
 * name, group, description, host or open steps hold every word.
 */
export function ChallengesHub({
	initial,
	initialCode,
	query = "",
}: {
	initial: Hub;
	initialCode?: string;
	query?: string;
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
	const show = showOf(params.get("show"));
	const setId = params.get("set");
	const [leaderboard, setLeaderboard] = useState<LeaderboardTarget | null>(
		null
	);
	const [codeOpen, setCodeOpen] = useState(false);
	const boardOpened = useOpenedOnce(leaderboard !== null);
	const codeOpened = useOpenedOnce(codeOpen);

	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: CHALLENGES_HUB_KEY });

	const redeem = useMutation({
		mutationFn: (code: string) =>
			api.post<ActivationResult>("/api/challenges/redeem", { code }),
		onError: (error) => toast.error(errorMessage(error)),
		// A code from the address bar is used once: a reload does not redeem it again.
		onSettled: () => replaceParams({ code: null }),
		onSuccess: async (result) => {
			setCodeOpen(false);
			toast.success("Event code redeemed", {
				description: `${result.setName} is live. Good luck!`,
			});
			replaceParams({ set: result.setId, show: null });
			await refresh();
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
	// New campaigns first, and the groups that hold them (#1559).
	const groups = useMemo(() => {
		const sorted = groupsOf(searchHub(data, query), show).map((group) => ({
			...group,
			sets: newFirst(group.sets, (set) => newIds.has(set.id)),
		}));
		return newFirst(sorted, ({ sets }) =>
			sets.some((set) => newIds.has(set.id))
		);
	}, [data, newIds, query, show]);
	const campaign = useMemo(
		() => pickCampaign(groups, setId, show),
		[groups, setId, show]
	);

	return (
		<>
			<div className="space-y-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<ShowSwitch
						onChange={(next) =>
							replaceParams({
								set: null,
								show: next === "live" ? null : next,
							})
						}
						value={show}
					/>
					<Button onClick={() => setCodeOpen(true)} size="sm" variant="ghost">
						<TicketIcon aria-hidden="true" />
						Redeem event code
					</Button>
				</div>
				<CampaignView
					campaign={campaign}
					faq={<ChallengesFaq />}
					groups={groups}
					newIds={newIds}
					nowMs={nowMs}
					onLeaderboard={(type, id) => setLeaderboard({ id, type })}
					onSelect={(id) => replaceParams({ set: id })}
					query={query}
					show={show}
					words={words}
				/>
			</div>

			{boardOpened ? (
				<LeaderboardDialog
					onClose={() => setLeaderboard(null)}
					target={leaderboard}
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
