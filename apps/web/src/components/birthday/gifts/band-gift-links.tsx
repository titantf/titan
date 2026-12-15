"use client";

import { BIRTHDAY_SENT_PATH } from "@hype/contracts/birthday-gifts";
import type { Route } from "next";
import Link from "next/link";

import { birthdayGiftHref } from "@/components/birthday/birthday";

import { bandGiftFriends } from "./friend-rules";
import { useBirthdayFriends } from "./use-birthday-friends";

/** Names before the list stops. */
const SHOWN = 3;

const CHIP =
	"inline-flex h-7 items-center rounded-full bg-[color-mix(in_oklch,var(--birthday-ink)_14%,transparent)] px-3 font-bold text-xs outline-none transition-colors hover:bg-[color-mix(in_oklch,var(--birthday-ink)_22%,transparent)] focus-visible:ring-2 focus-visible:ring-[var(--birthday-ink)]";

/**
 * Under the home band's names: a "Send a gift" link for each friend whose
 * birthday is today and who can still get one from the viewer, and "+N more"
 * to the send page's friend list past the first few. Nothing while there is
 * none (the band itself shows everyone celebrating).
 */
export function BandGiftLinks() {
	const friends = useBirthdayFriends();
	const { shown, more } = bandGiftFriends(friends.data?.items ?? [], SHOWN);
	if (shown.length === 0) {
		return null;
	}
	return (
		<ul
			aria-label="Send a birthday gift"
			className="mt-2 flex flex-wrap gap-1.5"
		>
			{shown.map((f) => (
				<li key={f.steamId}>
					<Link
						className={CHIP}
						href={birthdayGiftHref(f.steamId) as Route}
						prefetch={false}
					>
						Send {f.name || "your friend"} a gift
					</Link>
				</li>
			))}
			{more > 0 ? (
				<li>
					<Link
						aria-label={`${more} more ${more === 1 ? "friend" : "friends"} to send a gift`}
						className={CHIP}
						href={BIRTHDAY_SENT_PATH as Route}
						prefetch={false}
					>
						+{more} more
					</Link>
				</li>
			) : null}
		</ul>
	);
}
