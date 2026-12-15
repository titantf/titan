import {
	SANTA_BAN_YEARS,
	SANTA_GIFT_MAX_ITEMS,
	SANTA_MIN_LEVEL,
	SANTA_MIN_PLAY_HOURS,
	SANTA_OPEN_DAYS,
	type SantaEventView,
} from "@hype/contracts/secret-santa";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { docsUrl } from "@/components/core/docs-link";
import { formatCredits } from "@/lib/format";

import { utcStamp } from "./format";

/** Small drawn marks, one per part (ink on the page, no icon set). */
const GLYPHS = {
	chat: "M8 12 H40 V32 H22 L14 40 V32 H8 Z M16 20 H32 M16 26 H26",
	gift: "M8 20 H40 V40 H8 Z M6 14 H42 V20 H6 Z M24 14 V40 M24 14 C18 4 10 8 16 14 M24 14 C30 4 38 8 32 14",
	grinch: "M24 6 L42 38 H6 Z M24 18 V28 M24 33 V34",
	swap: "M10 18 H36 L30 12 M38 30 H12 L18 36",
	tag: "M6 24 L18 10 H42 V38 H18 Z M19 24 A2 2 0 1 0 19 24.1",
	time: "M24 6 A18 18 0 1 0 24 42 A18 18 0 1 0 24 6 M24 14 V24 L32 29",
} as const;

function Glyph({ name }: { name: keyof typeof GLYPHS }) {
	return (
		<svg
			aria-hidden="true"
			className="size-10 shrink-0 text-brand-text"
			viewBox="0 0 48 48"
		>
			<path
				d={GLYPHS[name]}
				fill="none"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="2.5"
			/>
		</svg>
	);
}

function Part({
	glyph,
	title,
	children,
}: {
	glyph: keyof typeof GLYPHS;
	title: string;
	children: ReactNode;
}) {
	return (
		<li className="flex gap-4 rounded-2xl bg-card p-4 sm:p-5">
			<Glyph name={glyph} />
			<div className="min-w-0 space-y-2">
				<h3 className="font-display font-extrabold text-lg uppercase leading-none">
					{title}
				</h3>
				<div className="space-y-2 text-[15px] text-muted-foreground">
					{children}
				</div>
			</div>
		</li>
	);
}

/**
 * The page explains itself in six parts: what it is, the timeline with the
 * real dates in UTC, the gift rules, secrecy and chat, re-matching, grinches.
 */
export function HowItWorks({ event }: { event: SantaEventView }) {
	const s = event.schedule;
	const minimum = formatCredits(event.minItemValueCents);
	const timeline: [string, string][] = [
		[utcStamp(s.signupClosesAt), "Sign-ups close."],
		[
			utcStamp(s.confirmClosesAt),
			"Confirmation closes after 24 hours. Players who did not confirm are left out, the rest are matched.",
		],
		[
			utcStamp(s.giftDeadlineAt),
			"Gift submissions close. Players who wrapped nothing are removed and the others are re-matched.",
		],
		[utcStamp(s.finalAt), "Re-matched gifts can no longer be changed."],
		[
			utcStamp(s.opensAt),
			`Parcels can be opened. Unopened ones are delivered after ${SANTA_OPEN_DAYS} days.`,
		],
	];
	return (
		<section aria-labelledby="sd-how" className="space-y-4">
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="sd-how"
				>
					How it works
				</h2>
				<Link
					className="rounded-sm font-semibold text-brand-text text-sm outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={docsUrl("community/secret-santa") as Route}
				>
					Full rules in the docs
				</Link>
			</div>
			<ol className="grid gap-3 lg:grid-cols-2">
				<Part glyph="gift" title="What it is">
					<p>
						A gift exchange between Titan players. You sign up, the site gives
						you one player to send a gift to, and another player is given you.
						It is automatic and it all happens here, with items from your Titan
						inventory: no trade offers, nothing on Steam.
					</p>
					<p>
						To sign up you need level {SANTA_MIN_LEVEL} and{" "}
						{SANTA_MIN_PLAY_HOURS} hours played.
					</p>
				</Part>
				<Part glyph="time" title="The timeline">
					<ol className="space-y-1.5">
						{timeline.map(([when, what]) => (
							<li className="flex flex-col sm:flex-row sm:gap-3" key={what}>
								<span className="shrink-0 font-semibold text-foreground tabular-nums sm:w-40">
									{when}
								</span>
								<span>{what}</span>
							</li>
						))}
					</ol>
				</Part>
				<Part glyph="tag" title="The gift">
					<p>
						A gift is 1 to {SANTA_GIFT_MAX_ITEMS} items from your inventory, and
						each item must be worth more than {minimum} at the shop price.
						Credits and gems cannot be given, nor can gift cards, Titan+ passes,
						EXP packs or refund tickets.
					</p>
					<p>
						Picking items is not giving. Your gift counts once you press "Wrap
						gift": the items then leave your inventory and wait in the parcel.
					</p>
				</Part>
				<Part glyph="chat" title="Secrecy and chat">
					<p>
						You see the name, wish note and likes of the player you give to.
						They do not see who you are until they open the parcel.
					</p>
					<p>
						You have two chats on this page: one with the player you give to,
						where you are "Your Secret Santa", and one with your own Santa,
						whose name stays hidden from you.
					</p>
				</Part>
				<Part glyph="swap" title="Re-matching">
					<p>
						When gift submissions close, every player who wrapped nothing is
						removed. If your recipient was one of them, your wrapped parcel goes
						to the next player who gave, and you may change it for them until{" "}
						{utcStamp(s.finalAt)}. If your Santa was one of them, another player
						who gave becomes your Santa.
					</p>
				</Part>
				<Part glyph="grinch" title="Grinches">
					<p>
						A matched player who gives nothing receives nothing and cannot join
						Secret Santa for {SANTA_BAN_YEARS} years. If you wrapped a gift, it
						is delivered and you receive one. Only if you are the single player
						who gave does your parcel come back to you.
					</p>
				</Part>
			</ol>
		</section>
	);
}
