import type { BirthdayFriend } from "@hype/contracts/birthday-gifts";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, GiftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { birthdayGiftHref } from "@/components/birthday/birthday";
import { BirthdayBadge } from "@/components/birthday/birthday-badge";

import { daysLeftText } from "./friend-rules";

/**
 * A friend's birthday, on a row that shows them (follow lists, the home
 * band): the birthday badge on the day itself, then "Send a gift" while the
 * window is open, or "Gift sent" once the viewer's gift is on its way.
 * Hidden when neither applies. `compact` keeps it to one small button.
 */
export function BirthdayFriendBadge({
	friend,
	compact = false,
}: {
	friend: BirthdayFriend;
	compact?: boolean;
}) {
	if (!(friend.canSend || friend.sent)) {
		return null;
	}
	const name = friend.name || friend.steamId;
	return (
		<span
			className={cn(
				"inline-flex flex-wrap items-center gap-2",
				compact ? "text-xs" : "text-sm"
			)}
		>
			{friend.birthdayToday && !compact ? <BirthdayBadge /> : null}
			{friend.sent ? (
				<span className="inline-flex items-center gap-1 text-muted-foreground">
					<CheckIcon aria-hidden="true" className="size-3.5" />
					Gift sent
					<span className="sr-only"> to {name}</span>
				</span>
			) : (
				<Button
					aria-label={`Send ${name} a birthday gift`}
					nativeButton={false}
					render={<Link href={birthdayGiftHref(friend.steamId) as Route} />}
					size={compact ? "xs" : "sm"}
					title={daysLeftText(friend.daysLeft)}
					variant="outline"
				>
					<GiftIcon aria-hidden="true" />
					Send a gift
				</Button>
			)}
		</span>
	);
}
