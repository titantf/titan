"use client";

import {
	BIRTHDAY_GIFT_WINDOW_DAYS,
	type BirthdayFriend,
} from "@hype/contracts/birthday-gifts";
import { FRIEND_MIN_AGE_DAYS } from "@hype/contracts/friends";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import {
	birthdayGiftHref,
	formatBirthday,
} from "@/components/birthday/birthday";
import { BirthdayBadge } from "@/components/birthday/birthday-badge";
import { UserAvatar } from "@/components/core/user-chip";
import { PlayerLevel } from "@/components/player/player-level";

import { daysLeftText } from "../friend-rules";

/** "Birthday today", "Birthday on 3 December". */
export function birthdayLine(friend: BirthdayFriend): string {
	return friend.birthdayToday
		? "Birthday today"
		: `Birthday on ${formatBirthday(friend.birthday)}`;
}

/** Avatar, name and where their birthday window stands. */
export function FriendSummary({ friend }: { friend: BirthdayFriend }) {
	return (
		<span className="flex min-w-0 items-center gap-3">
			<UserAvatar className="size-10" user={friend} />
			<span className="min-w-0">
				<span className="flex items-center gap-1 font-semibold">
					<span
						className="truncate"
						style={friend.nameColor ? { color: friend.nameColor } : undefined}
					>
						{friend.name || friend.steamId}
					</span>
					{friend.birthdayToday ? <BirthdayBadge /> : null}
					<PlayerLevel steamId={friend.steamId} />
				</span>
				<span className="block text-muted-foreground text-xs">
					{birthdayLine(friend)}
					{friend.canSend ? ` · ${daysLeftText(friend.daysLeft)}` : null}
				</span>
			</span>
		</span>
	);
}

/**
 * Friends whose birthday window is open, to pick who the gift is for. Each
 * leads to the flow for that friend (`?to=`); friends who already got the
 * viewer's gift say so.
 */
export function FriendPicker({
	friends,
	title = "Whose birthday is it?",
}: {
	friends: BirthdayFriend[];
	title?: string;
}) {
	const open = friends.filter((f) => f.canSend || f.sent);
	if (open.length === 0) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyTitle>No friend has a birthday right now</EmptyTitle>
					<EmptyDescription>
						Friends are players you follow who follow you back, for at least{" "}
						{FRIEND_MIN_AGE_DAYS} days. You can send one of them a gift on their
						birthday and for {BIRTHDAY_GIFT_WINDOW_DAYS} days after it.
					</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	return (
		<section aria-labelledby="birthday-friends-title" className="space-y-3">
			<h2 className="font-semibold text-lg" id="birthday-friends-title">
				{title}
			</h2>
			<ul className="grid gap-2 sm:grid-cols-2">
				{open.map((friend) => (
					<li key={friend.steamId}>
						{friend.canSend ? (
							<Link
								className="flex items-center justify-between gap-3 rounded-2xl bg-tint p-3 outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
								href={birthdayGiftHref(friend.steamId) as Route}
								prefetch={false}
							>
								<FriendSummary friend={friend} />
								<span className="inline-flex shrink-0 items-center gap-1 font-medium text-sm">
									Send a gift
									<ChevronRightIcon aria-hidden="true" className="size-4" />
								</span>
							</Link>
						) : (
							<div className="flex items-center justify-between gap-3 rounded-2xl bg-tint p-3">
								<FriendSummary friend={friend} />
								<span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground text-sm">
									<CheckIcon aria-hidden="true" className="size-4" />
									Gift sent
								</span>
							</div>
						)}
					</li>
				))}
			</ul>
		</section>
	);
}
