"use client";

import { Button } from "@hype/ui/components/button";
import { CheckIcon, GiftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import {
	birthdayGiftHref,
	birthdayShopHref,
} from "@/components/birthday/birthday";
import { useMe } from "@/hooks/use-me";

import { daysLeftText } from "./friend-rules";
import { useBirthdayFriends } from "./use-birthday-friends";
import "@/birthday-cake.css";

/**
 * The visitor's action on someone's birthday banner: "Send a gift" when the
 * birthday player is a friend whose window is open, "Gift sent" once the
 * visitor's gift is on its way. Wrapped items are between friends only, so
 * anyone else signed in gets the gift shop (a Titan+ pass or a gift card).
 */
export function BannerGiftAction({ steamId }: { steamId: string }) {
	const me = useMe();
	const signedIn = Boolean(me.data);
	const friends = useBirthdayFriends({ enabled: signedIn });
	const friend = friends.data?.items.find((f) => f.steamId === steamId);

	if (friend?.sent) {
		return (
			<p className="inline-flex items-center gap-1.5 text-sm text-white/85">
				<CheckIcon aria-hidden="true" className="size-4" />
				Your gift is on its way.
			</p>
		);
	}
	if (friend?.canSend) {
		return (
			<div className="flex flex-wrap items-center gap-3">
				<Button
					className="bday-gift-button text-[#121212] hover:text-[#121212]"
					nativeButton={false}
					render={<Link href={birthdayGiftHref(steamId) as Route} />}
				>
					<GiftIcon aria-hidden="true" /> Send a gift
				</Button>
				<p className="text-sm text-white/75">
					Items from your inventory, wrapped for the day.{" "}
					{daysLeftText(friend.daysLeft)}.
				</p>
			</div>
		);
	}
	const self = me.data?.user.steamId === steamId;
	if (signedIn && !self && friends.data) {
		return (
			<div className="flex flex-wrap items-center gap-3">
				<Button
					className="bday-gift-button text-[#121212] hover:text-[#121212]"
					nativeButton={false}
					render={<Link href={birthdayShopHref(steamId) as Route} />}
				>
					<GiftIcon aria-hidden="true" /> Gift Titan+
				</Button>
				<p className="text-sm text-white/75">
					A Titan+ pass or a gift card, wrapped for the day. Friends can also
					send items.
				</p>
			</div>
		);
	}
	return (
		<p className="text-sm text-white/75">
			Wish them a happy birthday! Friends can send a wrapped gift.
		</p>
	);
}
