"use client";

import { searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TicketIcon, TicketXIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { CHALLENGES_HUB_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

import { EventCodeDialog, NoEventCodeDialog } from "./event-code-dialog";
import { ChallengesFaq } from "./faq";
import type { OpenCategory, TabValue } from "./hub-parts";
import {
	ActionCard,
	BucketGrid,
	LeaderboardSetPanel,
	SetTabsSearch,
} from "./hub-parts";
import { searchHub, setsIn } from "./hub-search";
import type { LeaderboardTarget } from "./leaderboard-dialog";
import { LeaderboardDialog } from "./leaderboard-dialog";
import type { SetActions } from "./set-panel";
import { SetPanel } from "./set-panel";
import type { ActivationResult, Hub, HubSet, SetBucket } from "./types";
import { errorMessage } from "./utils";

/**
 * Challenge hub tabs. `query` (`?q=`) keeps the sets whose name, group,
 * description, host or unlocked challenges hold every word, in every tab.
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
	const [tab, setTab] = useState<TabValue>("available");
	const [open, setOpen] = useState<OpenCategory | null>(null);
	const [leaderboard, setLeaderboard] = useState<LeaderboardTarget | null>(
		null
	);
	const [codeOpen, setCodeOpen] = useState(false);
	const [noCodeOpen, setNoCodeOpen] = useState(false);

	const refresh = () =>
		queryClient.invalidateQueries({ queryKey: CHALLENGES_HUB_KEY });

	const accept = useMutation({
		mutationFn: (set: HubSet) =>
			api.post<ActivationResult>(`/api/challenges/sets/${set.id}/accept`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async (result) => {
			toast.success(
				result.status === "reenabled"
					? "Challenge re-enabled."
					: "Challenge accepted.",
				{ description: "Type !challenges in-game and force sync." }
			);
			await refresh();
		},
	});
	const disable = useMutation({
		mutationFn: (set: HubSet) =>
			api.post<ActivationResult>(`/api/challenges/sets/${set.id}/disable`),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async () => {
			toast.success("Challenge disabled.", {
				description: "Your progress is kept.",
			});
			await refresh();
		},
	});
	const redeem = useMutation({
		mutationFn: (code: string) =>
			api.post<ActivationResult>("/api/challenges/redeem", { code }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: async (result) => {
			setCodeOpen(false);
			toast.success("Challenge accepted", {
				description: `${result.setName}. Good luck!`,
			});
			setTab("active");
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

	const pendingSetId =
		(accept.isPending ? accept.variables?.id : null) ??
		(disable.isPending ? disable.variables?.id : null) ??
		null;
	const actions: SetActions = {
		onAccept: (set) => accept.mutate(set),
		onDisable: (set) => disable.mutate(set),
		onLeaderboard: (type, id) => setLeaderboard({ id, type }),
		pendingSetId,
	};

	const words = searchWords(query);
	const shown = useMemo(() => searchHub(data, query), [data, query]);
	const openCategory = useMemo(
		() => shown.categories.find((c) => c.id === open?.categoryId) ?? null,
		[shown.categories, open]
	);
	const openSets =
		openCategory && open ? setsIn(openCategory, open.bucket) : [];
	const warn = data.activeCount >= data.activeWarning;

	return (
		<>
			<Tabs onValueChange={(v) => setTab(v as TabValue)} value={tab}>
				<div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
					<TabsList variant="line">
						<TabsTrigger value="available">Available</TabsTrigger>
						<TabsTrigger value="active">
							Active
							<span
								className={cn(
									"font-mono text-xs tabular-nums",
									warn ? "text-destructive" : "text-muted-foreground"
								)}
								title={`You can only have ${data.activeLimit} challenges (not challenge sets) active at any point in time. Disable the sets you are not working on if you reach the limit.`}
							>
								{data.activeCount}/{data.activeLimit}
							</span>
						</TabsTrigger>
						<TabsTrigger value="disabled">Disabled</TabsTrigger>
						<TabsTrigger value="completed">Completed</TabsTrigger>
						<TabsTrigger value="expired">Expired</TabsTrigger>
						<TabsTrigger value="leaderboard">Leaderboard</TabsTrigger>
						<TabsTrigger value="events">Events</TabsTrigger>
						<TabsTrigger value="faq">FAQ</TabsTrigger>
					</TabsList>
				</div>
				<div className="pt-4">
					<SetTabsSearch hub={shown} query={query} tab={tab}>
						<TabsContent value="available">
							<BucketGrid
								bucket="available"
								extra={
									<ActionCard
										icon={<TicketIcon className="size-8" />}
										label="I have an event code!"
										onClick={() => setCodeOpen(true)}
									/>
								}
								hub={shown}
								onOpen={setOpen}
								words={words}
							/>
						</TabsContent>
						{(["active", "disabled", "completed", "expired"] as const).map(
							(bucket) => (
								<TabsContent key={bucket} value={bucket}>
									<BucketGrid
										bucket={bucket}
										hub={shown}
										onOpen={setOpen}
										words={words}
									/>
								</TabsContent>
							)
						)}
						<TabsContent value="leaderboard">
							<BucketGrid
								bucket="leaderboard"
								hub={shown}
								onOpen={setOpen}
								words={words}
							/>
						</TabsContent>
					</SetTabsSearch>
					<TabsContent value="events">
						<div className="grid gap-3 sm:grid-cols-2">
							<ActionCard
								icon={<TicketIcon className="size-8" />}
								label="I have an event code!"
								onClick={() => setCodeOpen(true)}
							/>
							<ActionCard
								icon={<TicketXIcon className="size-8" />}
								label="I do not have an event code"
								onClick={() => setNoCodeOpen(true)}
							/>
						</div>
					</TabsContent>
					<TabsContent value="faq">
						<ChallengesFaq />
					</TabsContent>
				</div>
			</Tabs>
			<p className="pt-6 text-center text-muted-foreground text-xs">
				Type <span className="font-mono">!challenges</span> in-game and perform
				a force sync after activating challenges.
			</p>

			<Dialog
				onOpenChange={(isOpen) => {
					if (!isOpen) {
						setOpen(null);
					}
				}}
				open={open !== null && openCategory !== null}
			>
				<DialogContent className="sm:max-w-3xl">
					<DialogHeader>
						<DialogTitle>{openCategory?.name}</DialogTitle>
						<DialogDescription className="whitespace-pre-line">
							{openCategory?.description}
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-2">
						{openSets.length === 0 ? (
							<p className="text-muted-foreground text-sm">
								Nothing left in this group.
							</p>
						) : null}
						{open?.bucket === "leaderboard"
							? openSets.map((set) => (
									<LeaderboardSetPanel
										key={set.id}
										onLeaderboard={actions.onLeaderboard}
										set={set}
										words={words}
									/>
								))
							: openSets.map((set) => (
									<SetPanel
										actions={actions}
										bucket={open?.bucket as SetBucket}
										key={set.id}
										set={set}
										words={words}
									/>
								))}
					</div>
					<Button onClick={() => setOpen(null)} variant="outline">
						Close
					</Button>
				</DialogContent>
			</Dialog>

			<LeaderboardDialog
				onClose={() => setLeaderboard(null)}
				target={leaderboard}
			/>
			<EventCodeDialog
				onOpenChange={setCodeOpen}
				onRedeem={(code) => redeem.mutate(code)}
				open={codeOpen}
				pending={redeem.isPending}
			/>
			<NoEventCodeDialog onOpenChange={setNoCodeOpen} open={noCodeOpen} />
		</>
	);
}
