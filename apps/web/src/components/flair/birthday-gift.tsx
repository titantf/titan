import { birthdayHatFor } from "@hype/contracts/flair-birthday";
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { PlayerAvatar } from "./player-avatar";

/**
 * "Happy birthday, here's your hat": the year's birthday hat drawn on the
 * player's own avatar, its name, and a way to wear it. For the birthday band
 * on the home page (components/birthday on eng/birthdays) once the hat is
 * given. `avatar` is the player's avatar element, as everywhere flair wraps
 * one. Renders nothing for a year without a hat.
 */
export function BirthdayGift({
	avatar,
	steamId,
	worn,
	year,
}: {
	avatar: ReactNode;
	steamId: string;
	/** True when the hat is already on: the button then says so. */
	worn?: boolean;
	year: number;
}) {
	const id = birthdayHatFor(year);
	const item = id ? findFlairItem(id) : undefined;
	if (!(id && item)) {
		return null;
	}
	return (
		<div className="flex items-center gap-4 rounded-2xl bg-tint p-4">
			<span className="shrink-0 pt-4">
				<PlayerAvatar context="profile" flair={{ hat: id }} steamId={steamId}>
					{avatar}
				</PlayerAvatar>
			</span>
			<div className="min-w-0 space-y-1.5">
				<p className="font-display font-extrabold text-lg uppercase leading-none">
					A hat for your birthday
				</p>
				<p className="text-muted-foreground text-sm">
					<ColouredText text={item.name} /> is yours to keep. There's a new one
					every year.
				</p>
				<Link
					className={buttonVariants({
						size: "sm",
						variant: worn ? "ghost" : "default",
					})}
					href={"/loadout#look" as Route}
				>
					{worn ? "Wearing it" : "Wear it"}
				</Link>
			</div>
		</div>
	);
}
