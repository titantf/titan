import type { ReferralInvite } from "@hype/contracts/referrals";
import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { InviteJoinButton } from "@/components/core/invite-join-button";
import { LinkEnded } from "@/components/core/link-ended";
import { barText } from "@/components/core/referral-steps";
import { UserAvatar } from "@/components/core/user-chip";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { NOINDEX, pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ code: string }>;
}

const DAY_MS = 86_400_000;
const CODE_RE = /^\d{1,17}$/;

/** Request-cached so generateMetadata and the page share one API call. */
const load = cache((code: string) =>
	CODE_RE.test(code)
		? apiGetOrNull<ReferralInvite>(`/api/core/referrals/invite/${code}`)
		: Promise.resolve(null)
);

const nameOf = ({ player }: ReferralInvite) => player.name || "A Titan player";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { code } = await params;
	const invite = await load(code);
	if (!invite) {
		return { ...NOINDEX, title: "Invite not found" };
	}
	const name = nameOf(invite);
	return {
		...pageMetadata({
			description: `${name} invites you to play Team Fortress 2 on Titan. One button joins the server they are on, and you both get gems once you have played.`,
			image: null,
			path: `/join/${code}`,
			title: `Play with ${name}`,
		}),
		...NOINDEX,
	};
}

/** /join/[code]: what a player's invite link opens (#2090). */
export default async function JoinPage({ params }: Props) {
	const { code } = await params;
	const invite = await load(code);
	if (!invite) {
		return (
			<LinkEnded
				href="/servers"
				label="See all servers"
				title="This invite does not exist"
			>
				Ask your friend for the link again, or pick a server yourself.
			</LinkEnded>
		);
	}
	const { player, rules, server } = invite;
	const name = nameOf(invite);
	const days = Math.round(rules.claimWindowMs / DAY_MS);
	return (
		<PageContainer className="max-w-xl">
			<article className="flex flex-col items-center rounded-3xl bg-card px-6 py-8 text-center">
				<UserAvatar className="size-20" user={player} />
				<p className="mt-4 text-muted-foreground text-sm">
					You are invited to play Team Fortress 2 with
				</p>
				<h1 className="mt-1.5 max-w-full text-balance break-words font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					{name}
				</h1>
				{server ? (
					<>
						<p className="mt-5 max-w-full break-words font-semibold">
							{server.hostname}
						</p>
						<dl className="mt-3 flex gap-8 text-sm">
							<div>
								<dt className="text-muted-foreground text-xs">Map</dt>
								<dd className="font-semibold">{server.mapName}</dd>
							</div>
							<div>
								<dt className="text-muted-foreground text-xs">Players</dt>
								<dd className="font-semibold tabular-nums">
									{server.players} of {server.slots}
								</dd>
							</div>
						</dl>
						<div className="mt-6 max-w-full">
							<InviteJoinButton connectUrl={server.connectUrl} name={name} />
						</div>
					</>
				) : (
					<>
						<p className="mt-5 max-w-sm text-sm">
							{name} is not on a server right now. Pick one and start without
							them.
						</p>
						<Link
							className={buttonVariants({ className: "mt-6", size: "lg" })}
							href="/servers"
						>
							See all servers
						</Link>
					</>
				)}
				<p className="mt-6 max-w-sm text-muted-foreground text-sm">
					New here? Type <code>!invite</code> in game in your first {days} days
					and pick {name}. You both get{" "}
					<CurrencyAmount amount={rules.rewardGems} currency="gems" /> when you
					reach {barText(rules)}.
				</p>
			</article>
		</PageContainer>
	);
}
