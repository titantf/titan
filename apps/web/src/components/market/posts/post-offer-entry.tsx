import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import type { Route } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { TradeScore } from "@/components/trade-reputation/trade-score";
import { apiGetOrNull } from "@/lib/api";

import { OfferBuilder } from "../offer-builder/offer-builder";
import { BOARD_HREF } from "./board-query";
import type { TradePostOfferContext, TradePostOfferState } from "./types";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/iu;

const BLOCKED: Record<
	Exclude<TradePostOfferState, "ok">,
	{ text: string; title: string }
> = {
	blocked: {
		text: "One of you blocked the other. Look for another post on the board.",
		title: "You can't trade with this player",
	},
	closed: {
		text: "Offers can no longer be made from it. Look for another post on the board.",
		title: "This trade post is closed",
	},
	guild: {
		text: "Look for another post on the board.",
		title: "Only members of the poster's guild can make an offer",
	},
	offers_off: {
		text: "Ask the poster for their trade link to send an ordinary trade offer.",
		title: "The poster does not take offers from this post",
	},
	pending: {
		text: "You can have one pending offer per post. Cancel it in your sent offers to send a different one.",
		title: "You already have an offer on this post",
	},
	self: {
		text: "You cannot send a trade offer to yourself.",
		title: "This is your own post",
	},
	signed_out: {
		text: "Trade offers are tied to your Steam account.",
		title: "Sign in to make an offer",
	},
	stopped: {
		text: "Look for another post on the board.",
		title: "This post's items can't be traded any more",
	},
};

function Blocked({
	title,
	text,
	href,
	action,
}: {
	title: string;
	text: string;
	href: Route;
	action: string;
}) {
	return (
		<PageContainer>
			<PageHeader title="New trade offer" />
			<Empty className="rounded-xl bg-card">
				<EmptyHeader>
					<EmptyTitle>{title}</EmptyTitle>
					<EmptyDescription>{text}</EmptyDescription>
				</EmptyHeader>
				<EmptyContent>
					<Link className={buttonVariants({ size: "sm" })} href={href}>
						{action}
					</Link>
				</EmptyContent>
			</Empty>
		</PageContainer>
	);
}

/**
 * `/trading/new?post=<id>`: the trade offer builder opened from a trade post
 * (signed-in viewers). The post is the permission: no trade URL secret is
 * read or sent. The builder starts with the post's items picked on the
 * poster's side and can only ask for those.
 */
export async function PostOfferEntry({ postId }: { postId: string }) {
	const context = OBJECT_ID_RE.test(postId)
		? await apiGetOrNull<TradePostOfferContext>(
				`/api/market/posts/${postId}/offer-context`
			)
		: null;
	if (!context) {
		return (
			<Blocked
				action="The Outpost"
				href={BOARD_HREF as Route}
				text="It may have been removed. Look for another post on the board."
				title="This trade post does not exist"
			/>
		);
	}
	const back = `/market/posts/${context.postId}` as Route;
	if (context.state !== "ok") {
		const { text, title } = BLOCKED[context.state];
		return context.state === "pending" ? (
			<Blocked
				action="My sent offers"
				href="/trading/sent"
				text={text}
				title={title}
			/>
		) : (
			<Blocked
				action="Back to the post"
				href={back}
				text={text}
				title={title}
			/>
		);
	}
	return (
		<PageContainer>
			<PageHeader
				badge={<TradeScore always steamId={context.partner.steamId} />}
				description={`You are making an offer on ${context.partner.name}'s trade post. Their side starts with the items of the post, and you can only ask for those. Add what you give and send it. Nothing is held until they accept.`}
				title={`Offer to ${context.partner.name}`}
			/>
			<OfferBuilder
				partner={context.partner}
				partnerRef={context.partner.userId}
				post={{
					id: context.postId,
					items: context.items.map((entry) => entry.inventoryItemId),
				}}
				secret=""
			/>
		</PageContainer>
	);
}
