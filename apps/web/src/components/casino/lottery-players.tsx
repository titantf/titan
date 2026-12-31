"use client";

import { BottomSheet, SheetBody } from "@hype/ui/components/bottom-sheet";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { useIsMobile } from "@hype/ui/hooks/use-mobile";
import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon, UsersIcon } from "lucide-react";
import { Num } from "@/components/core/num";
import { PageThread } from "@/components/social/page-thread";
import { api } from "@/lib/api-client";
import { LOTTERY_KEY } from "@/lib/live/query-keys";
import { countLabel } from "./format";
import {
	LotteryParticipantsList,
	useLotteryParticipants,
	usePlayersParam,
} from "./lottery-participants";
import type { LotteryView } from "./types";

/** "12 players · 340 tickets" once the list has loaded. */
function useCountLine(lotteryId: string): string | null {
	const { data } = useLotteryParticipants(lotteryId);
	return data
		? `${countLabel(data.total, "player", "players")} · ${countLabel(
				data.lottery.ticketCount,
				"ticket",
				"tickets"
			)}`
		: null;
}

/** The open round, from the lottery panel's query (and its polling): a draw moves to the new one. */
const useOpenRound = (initial: LotteryView | null) =>
	useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<LotteryView>("/api/casino/lottery"),
		queryKey: LOTTERY_KEY,
		retry: false,
	}).data?.lottery;

/** The comments of the open round (#1636). */
export function CurrentLotteryComments({
	initial,
}: {
	initial: LotteryView | null;
}) {
	const lottery = useOpenRound(initial);
	return lottery ? <PageThread id={lottery.number} type="lottery" /> : null;
}

/**
 * The players of the open round under the lottery panel: a card on desktop,
 * a button that opens a bottom sheet on phones.
 */
export function CurrentLotteryPlayers({
	initial,
}: {
	initial: LotteryView | null;
}) {
	const lottery = useOpenRound(initial);
	if (!lottery) {
		return null;
	}
	return (
		<CurrentRoundCard
			key={lottery.id}
			lotteryId={lottery.id}
			number={lottery.number}
		/>
	);
}

function CurrentRoundCard({
	lotteryId,
	number,
}: {
	lotteryId: string;
	number: number;
}) {
	const phone = useIsMobile();
	const { close, open, openId } = usePlayersParam();
	const counts = useCountLine(lotteryId);
	const title = (
		<>
			Players in lottery #<Num value={number} />
		</>
	);
	if (phone) {
		return (
			<Card size="sm">
				<CardHeader>
					<CardTitle>{title}</CardTitle>
					<CardDescription>{counts ?? "Who is in this round"}</CardDescription>
					<CardAction>
						<Button
							onClick={() => open(lotteryId)}
							size="sm"
							type="button"
							variant="outline"
						>
							<UsersIcon />
							Players
						</Button>
					</CardAction>
				</CardHeader>
				<BottomSheet
					onOpenChange={(next) => (next ? open(lotteryId) : close())}
					open={openId === lotteryId}
					title={title}
				>
					<SheetBody className="px-4 pt-1 pb-4">
						<LotteryParticipantsList lotteryId={lotteryId} />
					</SheetBody>
				</BottomSheet>
			</Card>
		);
	}
	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<CardDescription>
					Everyone with tickets or items in this round.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<LotteryParticipantsList
					className="max-h-[36rem] overflow-y-auto"
					lotteryId={lotteryId}
				/>
			</CardContent>
		</Card>
	);
}

/**
 * A past round's "Players" button in the history: the list opens inside the
 * card on desktop and in a bottom sheet on phones, its winner and prize first.
 */
export function RoundPlayersToggle({
	lotteryId,
	number,
}: {
	lotteryId: string;
	number: number;
}) {
	const phone = useIsMobile();
	const { close, open, openId } = usePlayersParam();
	const isOpen = openId === lotteryId;
	const title = (
		<>
			Players in lottery #<Num value={number} />
		</>
	);
	return (
		<>
			<Button
				aria-expanded={isOpen}
				className="self-start"
				onClick={() => (isOpen ? close() : open(lotteryId))}
				size="sm"
				type="button"
				variant="ghost"
			>
				<UsersIcon />
				Players
				{phone ? null : (
					<ChevronDownIcon
						className={isOpen ? "rotate-180 transition-transform" : ""}
					/>
				)}
			</Button>
			{phone ? (
				<BottomSheet
					onOpenChange={(next) => (next ? open(lotteryId) : close())}
					open={isOpen}
					title={title}
				>
					<SheetBody className="px-4 pt-1 pb-4">
						<LotteryParticipantsList lotteryId={lotteryId} />
					</SheetBody>
				</BottomSheet>
			) : null}
			{!phone && isOpen ? (
				<LotteryParticipantsList
					className="max-h-[32rem] overflow-y-auto"
					lotteryId={lotteryId}
				/>
			) : null}
		</>
	);
}
