"use client";

import { Button } from "@hype/ui/components/button";
import { GiftIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { profileHref, UserAvatar } from "@/components/core/user-chip";
import { nameColorStyle } from "@/lib/name-color";
import type { Birthday } from "./birthday";
import {
	birthdayGiftHref,
	formatBirthday,
	untilText,
	upcomingBirthdays,
} from "./birthday";
import { BirthdayCake } from "./cake";

export interface BirthdayMember {
	avatar: string;
	/** Null when not set or not public. */
	birthday: Birthday | null;
	name: string;
	nameColor?: string;
	steamId: string;
}

/**
 * For a faction page: members with a birthday in the next week, soonest
 * first, each with a gift button. Today's birthdays get the cake and a
 * filled button. Renders nothing when no one has a birthday coming.
 */
export function BirthdaysThisWeek({
	members,
	viewerSteamId,
	within = 7,
}: {
	members: BirthdayMember[];
	/** The viewer is not offered a gift to themselves. */
	viewerSteamId?: string | null;
	within?: number;
}) {
	const list = upcomingBirthdays(members, within);
	if (list.length === 0) {
		return null;
	}
	return (
		<section aria-label="Birthdays this week" className="bday-week space-y-2">
			<h3 className="flex items-center gap-2 font-bold text-sm">
				<BirthdayCake size={18} />
				Birthdays this week
			</h3>
			<ul
				className="divide-y rounded-2xl border bg-card"
				suppressHydrationWarning
			>
				{list.map((m) => {
					const today = m.days === 0;
					return (
						<li
							className="flex items-center gap-3 px-3 py-2.5"
							data-today={today ? "" : undefined}
							key={m.steamId}
						>
							<Link className="shrink-0" href={profileHref(m.steamId)}>
								<UserAvatar className="size-9" user={m} />
							</Link>
							<div className="min-w-0 flex-1">
								<Link
									className="block truncate font-semibold text-sm hover:underline"
									href={profileHref(m.steamId)}
									style={nameColorStyle(m.nameColor ?? "")}
								>
									{m.name}
								</Link>
								<p className="text-muted-foreground text-xs">
									<span className={today ? "bday-today-text" : undefined}>
										{untilText(m.days)}
									</span>
									, {formatBirthday(m.birthday)}
								</p>
							</div>
							{m.steamId === viewerSteamId ? null : (
								<Button
									aria-label={`Send ${m.name} a gift`}
									className={
										today
											? "bday-gift-button text-[#121212] hover:text-[#121212]"
											: undefined
									}
									render={<Link href={birthdayGiftHref(m.steamId) as Route} />}
									size="sm"
									variant={today ? "default" : "outline"}
								>
									<GiftIcon />
									<span className="max-sm:sr-only">Gift</span>
								</Button>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}
