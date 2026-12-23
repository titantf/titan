"use client";

import { type BirthdayGift, knownWrap } from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { GiftIcon } from "lucide-react";
import Link from "next/link";

import { profileHref, UserAvatar } from "@/components/core/user-chip";
import { PlayerLevel } from "@/components/player/player-level";
import { RelativeTime } from "@/components/site/relative-time";

import { GiftContentsLine } from "./gift-contents";
import { GiftWrapArt } from "./gift-wrap-art";

/** Where the gift is now, as its side sees it. */
function StateLine({
	gift,
	side,
}: {
	gift: BirthdayGift;
	side: "received" | "sent";
}) {
	if (gift.state === "returned") {
		return (
			<p className="text-muted-foreground text-xs">
				Returned
				{gift.returnedAt ? (
					<>
						{" "}
						<RelativeTime date={gift.returnedAt} withTitle />
					</>
				) : null}
				{side === "sent" ? ". The contents came back to you." : null}
			</p>
		);
	}
	if (gift.state === "opened" && gift.openedAt) {
		return (
			<p className="text-muted-foreground text-xs">
				<RelativeTime date={gift.openedAt} prefix="Opened" withTitle />
			</p>
		);
	}
	return (
		<p className="text-muted-foreground text-xs">
			{side === "sent" ? "Wrapped, not opened yet. Sent " : "Arrived "}
			<RelativeTime date={gift.createdAt} withTitle />
		</p>
	);
}

/**
 * One birthday gift in a list. Received: who it is from, and Unwrap while it
 * is wrapped (the contents stay a surprise until then). Sent: who it went
 * to, what was in it and whether it was opened or returned.
 */
export function PresentCard({
	gift,
	side,
	onUnwrap,
}: {
	gift: BirthdayGift;
	side: "received" | "sent";
	onUnwrap?: () => void;
}) {
	const person = side === "received" ? gift.from : gift.to;
	const name = person.name || person.steamId;
	const wrapped = gift.state === "wrapped";
	return (
		<article className="flex h-full gap-3 rounded-2xl bg-card p-3 text-card-foreground">
			<GiftWrapArt
				className="mt-1"
				size={56}
				state={wrapped ? "wrapped" : "opened"}
				wrap={knownWrap(gift.wrap)}
			/>
			<div className="min-w-0 flex-1 space-y-1.5">
				<div className="flex items-center gap-2">
					<Link
						aria-hidden="true"
						className="shrink-0"
						href={profileHref(person.steamId)}
						prefetch={false}
						tabIndex={-1}
					>
						<UserAvatar className="size-6" user={person} />
					</Link>
					<p className="min-w-0 truncate text-sm">
						{side === "received" ? "From " : "To "}
						<Link
							className="font-semibold underline-offset-2 hover:underline"
							href={profileHref(person.steamId)}
							prefetch={false}
						>
							{name}
						</Link>
					</p>
					<PlayerLevel steamId={person.steamId} />
				</div>
				<StateLine gift={gift} side={side} />
				{gift.contents ? <GiftContentsLine contents={gift.contents} /> : null}
				{gift.note && (side === "sent" || !wrapped) ? (
					<p className="line-clamp-3 whitespace-pre-line break-words text-sm">
						{gift.note}
					</p>
				) : null}
				{side === "received" && wrapped && onUnwrap ? (
					<Button
						aria-label={`Unwrap the present from ${name}`}
						className="mt-1"
						onClick={onUnwrap}
						size="sm"
					>
						<GiftIcon aria-hidden="true" />
						Unwrap
					</Button>
				) : null}
			</div>
		</article>
	);
}
