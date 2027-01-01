import type { BanAppealResponse } from "@hype/contracts/ban-appeal";
import type { TicketThread } from "@hype/contracts/support";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { banAppealHref } from "@/components/core/ban-appeal-status";
import { BackLink } from "@/components/site/back-link";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { load } from "@/components/support/server-api";
import { TicketReplyBox } from "@/components/support/ticket-reply-box";
import { TicketSeen } from "@/components/support/ticket-seen";
import { TicketThreadView } from "@/components/support/ticket-thread";
import { TopicPanel } from "@/components/support/topic-panel";
import { parseRouteNumber } from "@/lib/route-params";
import { NOINDEX } from "@/lib/seo";

export async function generateMetadata({
	params,
}: {
	params: Promise<{ number: string }>;
}): Promise<Metadata> {
	const { number } = await params;
	return { ...NOINDEX, title: `Request #${parseRouteNumber(number) ?? ""}` };
}

export default async function TicketPage({
	params,
}: {
	params: Promise<{ number: string }>;
}) {
	const { number } = await params;
	const n = parseRouteNumber(number);
	if (n === null) {
		notFound();
	}
	// Before the read: an answer that comes in during it stays unread.
	const readAt = new Date().toISOString();
	const res = await load<TicketThread>(`/api/support/tickets/${n}`);
	if (!res.ok && res.status === 404) {
		// Ban appeals were tickets before #1629: an old link opens the appeal.
		const own = await load<BanAppealResponse>("/api/core/bans/appeal", {
			number: n,
		});
		if (own.ok && own.data.appeal?.number === n) {
			redirect(banAppealHref(n));
		}
		notFound();
	}
	return (
		<PageContainer className="max-w-4xl">
			<BackLink className="mb-3" href="/tickets">
				My requests
			</BackLink>
			{res.ok ? (
				<>
					<TicketSeen at={readAt} number={res.data.ticket.number} />
					<PageHeader title={res.data.ticket.subject} />
					<TopicPanel thread={res.data} />
					<TicketThreadView thread={res.data} />
					<div className="mt-6">
						<TicketReplyBox
							mode="user"
							number={res.data.ticket.number}
							status={res.data.ticket.status}
						/>
					</div>
				</>
			) : (
				<SignInRequired description="Sign in with Steam to view this request." />
			)}
		</PageContainer>
	);
}
