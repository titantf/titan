"use client";

import { INVITE_TTL_MS } from "@hype/contracts/live-trade-rules";
import type { LiveTradeStatus } from "@hype/contracts/live-trades";
import { usePathname } from "next/navigation";
import { useNow } from "@/components/market/auctions/use-now";
import { TRADING_PAGES } from "@/config/trading-pages";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { BackToTable } from "./back-to-table";
import { liveTradePath } from "./paths";
import { FLOATING, InviteCard } from "./trade-invite";
import { useAnswerInvite, useLiveTradeStatus } from "./use-invites";

/** The newest invite that still runs, or the way back to the open table. */
function Float({ status }: { status: LiveTradeStatus }) {
	const pathname = usePathname();
	const now = useNow(status.now);
	const answer = useAnswerInvite();
	const left = (createdAt: number) => createdAt + INVITE_TTL_MS - now;
	const [invite] = status.invites
		.filter((one) => left(one.createdAt) > 0)
		.sort((a, b) => b.createdAt - a.createdAt);
	const { current } = status;
	// The page of a table shows its own invite and its own state.
	if (invite && pathname !== liveTradePath(invite.id)) {
		return (
			<InviteCard
				busy={answer.isPending}
				className={FLOATING}
				from={invite.from}
				left={left(invite.createdAt)}
				now={now}
				onAnswer={(reply) => answer.mutate({ answer: reply, id: invite.id })}
			/>
		);
	}
	if (current && !pathname.startsWith(TRADING_PAGES.live.path)) {
		return <BackToTable className={FLOATING} current={current} />;
	}
	return null;
}

function SignedIn() {
	const { data: status } = useLiveTradeStatus();
	return status ? <Float status={status} /> : null;
}

/**
 * Invites to a live trade (#535) reach the player on every page. While the flag
 * is off only the start page shows them, to the `tester` the API let in.
 */
export function LiveTradeFloat({ tester = false }: { tester?: boolean }) {
	const { liveTrades } = useFlags();
	const { data: me } = useMe();
	return liveTrades !== tester && me ? <SignedIn /> : null;
}
