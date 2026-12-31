import {
	SANTA_GIFT_MAX_ITEMS,
	SANTA_OPEN_DAYS,
	type SantaEventView,
	type SantaStage,
} from "@hype/contracts/secret-santa";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { docsUrl } from "@/components/core/docs-link";
import { Credits } from "@/components/core/num";
import { useShownZone } from "@/hooks/use-viewer-zone";

import { stampText } from "./format";

/** Small drawn marks, one per part (ink on the page, no icon set). */
const GLYPHS = {
	gift: "M8 20 H40 V40 H8 Z M6 14 H42 V20 H6 Z M24 14 V40 M24 14 C18 4 10 8 16 14 M24 14 C30 4 38 8 32 14",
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

/** Until when a player can join, or that it is too late. */
export function joinLine(stage: SantaStage, closesAt: string): string {
	return stage === "upcoming" || stage === "join"
		? `You can join any time until ${closesAt}.`
		: `Joining closed on ${closesAt}.`;
}

/**
 * The page explains itself in four parts: what it is, the gift rules,
 * matching and secrecy, opening day. Times are the real ones, on the
 * viewer's clock.
 */
export function HowItWorks({ event }: { event: SantaEventView }) {
	const zone = useShownZone();
	const s = event.schedule;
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
						A gift exchange between Titan players, with items from your Titan
						inventory. Any signed-in player can join: put a gift in and you are
						in. No trade offers, nothing on Steam.
					</p>
					<p>{joinLine(event.stage, stampText(s.signupClosesAt, zone))}</p>
				</Part>
				<Part glyph="tag" title="The gift">
					<p>
						A gift is 1 to {SANTA_GIFT_MAX_ITEMS} items from your inventory, and
						each item must be worth more than{" "}
						<Credits cents={event.minItemValueCents} /> at the shop price. Gift
						Shop items (gift cards, Titan+ passes, EXP packs) count, and so do
						items you were given. Credits, gems and refund tickets cannot be
						given.
					</p>
					<p>
						When you put your gift in, the items leave your inventory and wait
						in a sealed parcel. You can swap items until joining closes.
					</p>
				</Part>
				<Part glyph="swap" title="Matching">
					<p>
						Players who are waiting are matched as soon as there are two or more
						of them, and a match never changes. Until you are matched you can
						take your gift back.
					</p>
					<p>
						When joining closes, a last player still waiting is added to the
						existing chain of gifts. If there is nobody to match with at all,
						the gift comes back.
					</p>
				</Part>
				<Part glyph="time" title="Opening day">
					<p>
						Who you give to and who gives to you stay secret until{" "}
						{stampText(s.opensAt, zone)}. Then you open your parcel and see who
						sent it.
					</p>
					<p>
						A parcel nobody opens is delivered to its recipient after{" "}
						{SANTA_OPEN_DAYS} days.
					</p>
				</Part>
			</ol>
		</section>
	);
}
