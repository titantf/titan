"use client";

import type {
	OwnTradeBan,
	OwnTradeBanResponse,
} from "@hype/contracts/trade-bans";
import { Card, CardContent } from "@hype/ui/components/card";
import { useQuery } from "@tanstack/react-query";

import { ViewerDate } from "@/components/core/viewer-date";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { TradeBanAppealForm } from "./trade-ban-appeal-form";

/** The player's own trade ban, or the line that says there is none. */
export function TradeBanStatus({ initial }: { initial?: OwnTradeBanResponse }) {
	const query = useQuery({
		initialData: initial,
		queryFn: () => api.get<OwnTradeBanResponse>("/api/me/trade-ban"),
		queryKey: ["me", "trade-ban"],
	});
	const ban = query.data?.ban;
	return (
		<QueryState
			empty={
				<Card>
					<CardContent>
						<p>You have no trade ban. You can trade as usual.</p>
					</CardContent>
				</Card>
			}
			error={firstLoadError(query)}
			isEmpty={!ban}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-40" count={1} />}
		>
			{ban ? (
				<Card className="max-w-2xl">
					<CardContent className="space-y-5">
						<Facts ban={ban} />
						<p className="text-muted-foreground text-sm">
							Your items stay yours, and you can always take back what you put
							up for sale. Until the ban ends you can't trade, sell, buy from
							players, gift, join giveaways or post on the Outpost.
						</p>
						{ban.appeal ? <AppealState appeal={ban.appeal} /> : null}
						{query.data?.canAppeal ? <TradeBanAppealForm /> : null}
					</CardContent>
				</Card>
			) : null}
		</QueryState>
	);
}

const Facts = ({ ban }: { ban: OwnTradeBan }) => (
	<dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
		<dt className="text-muted-foreground">Reason</dt>
		<dd className="min-w-0 break-words font-medium">{ban.reason}</dd>
		<dt className="text-muted-foreground">Given</dt>
		<dd>
			<ViewerDate at={ban.createdAt} format="time" />
		</dd>
		<dt className="text-muted-foreground">Ends</dt>
		<dd>
			{ban.expiresAt ? (
				<ViewerDate at={ban.expiresAt} format="time" />
			) : (
				"No end date"
			)}
		</dd>
	</dl>
);

const AppealState = ({
	appeal,
}: {
	appeal: NonNullable<OwnTradeBan["appeal"]>;
}) => (
	<div className="space-y-2">
		<h2 className="font-semibold">
			{appeal.status === "open"
				? "Your appeal waits for staff"
				: "Your appeal was declined"}
		</h2>
		<p className="whitespace-pre-wrap break-words text-sm">{appeal.message}</p>
		{appeal.answer ? (
			<p className="whitespace-pre-wrap break-words text-sm">
				<span className="text-muted-foreground">Answer from staff: </span>
				{appeal.answer}
			</p>
		) : null}
	</div>
);
