"use client";

import type { LiveTradeCandidates } from "@hype/contracts/live-trades";
import { useQuery } from "@tanstack/react-query";
import { firstLoadError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";
import { BackToTable } from "./back-to-table";
import { LIVE_TRADES_API, PLAYERS_KEY } from "./paths";
import { LiveTradeLobby } from "./trade-lobby";
import { useInvitePlayer, useLiveTradeStatus } from "./use-invites";

/** `/trading/live`: the viewer's open table, and whom to invite to a new one. */
export function LiveTradeStart() {
	const { data: status } = useLiveTradeStatus();
	const players = useQuery({
		queryFn: () => api.get<LiveTradeCandidates>(`${LIVE_TRADES_API}/players`),
		queryKey: PLAYERS_KEY,
		refetchInterval: livePoll(20_000),
	});
	const invite = useInvitePlayer();
	return (
		<div className="space-y-4">
			{status?.current ? <BackToTable current={status.current} /> : null}
			<LiveTradeLobby
				busy={invite.isPending}
				candidates={players.data?.candidates ?? []}
				error={firstLoadError(players)}
				loading={players.isPending}
				onInvite={(user) => invite.mutate(user.userId)}
				onInviteByName={(query) => invite.mutate(query)}
				onRetry={() => players.refetch()}
			/>
		</div>
	);
}
