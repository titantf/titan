import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { DOCS_URL } from "@/components/core/docs-link";
import { EXTERNAL_LINKS } from "@/lib/external-links";
import { TAP_TALL } from "@/lib/tap-area";

import { LandingQuestion } from "./landing-lazy";
import { DISPLAY, KICKER } from "./parts";

/** A page outside titan.tf, named in an answer. */
function OffSite({ children, href }: { children: ReactNode; href: string }) {
	return (
		<a
			className="font-semibold underline"
			href={href}
			rel="noopener noreferrer"
			target="_blank"
		>
			{children}
		</a>
	);
}

const QUESTIONS: readonly { answer: ReactNode; question: string }[] = [
	{
		answer: (
			<>
				A computer with Team Fortress 2, which is free on{" "}
				<OffSite href="https://store.steampowered.com/app/440">Steam</OffSite>.
				Our servers are free too. On a phone or tablet you can use the website,
				but not play.
			</>
		),
		question: "What do I need to play?",
	},
	{
		answer: (
			<>
				File a new report, or track the ones you sent, under{" "}
				<Link className="font-semibold underline" href="/tickets">
					Tickets
				</Link>
				. You can also speak up on the forum or on the{" "}
				<OffSite href={EXTERNAL_LINKS.discord}>Discord server</OffSite>.
			</>
		),
		question: "How can I report another player or a bug?",
	},
	{
		answer:
			"Gems are a powerful currency on our servers. One drops for every 3 minutes you spend on any server. They buy all sorts of resources, from Titan credits to TF2 items.",
		question: "What can gems be used for?",
	},
	{
		answer:
			"Levels come from the total experience points you have earned so far. A wide range of activities, from just playing to winning a round, grants XP. The first 3,000+ levels each give you a unique level badge tag in front of your name.",
		question: "How can I level up?",
	},
	{
		answer:
			"One of the few ways to get chests is to earn experience points and level up. Some event chests have a different name and come by other means. Opening a chest gives you a random item from the pool the chest is tied to.",
		question: "What do chests do? How can I get them?",
	},
	{
		answer: (
			<>
				A monetary contribution programme that gives subscribers a wide range of
				cosmetic benefits that do not grant any competitive advantage, in game
				and on the website, and can be paid by card or with TF2 keys. See{" "}
				<Link className="font-semibold underline" href="/plus">
					Titan+
				</Link>
				.
			</>
		),
		question: "What is Titan+?",
	},
	{
		answer: (
			<>
				We are always looking for new moderators. Send an application, or track
				the ones you sent, under{" "}
				<Link className="font-semibold underline" href="/apply">
					Apply
				</Link>
				.
			</>
		),
		question: "How can I join the moderating team?",
	},
];

/** The questions people ask first, each one opens in place. */
export function Questions() {
	return (
		<section
			aria-labelledby="questions-title"
			className="grid @4xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-10 gap-y-6 @2xl:px-10 px-5 @2xl:pt-20 pt-14 pb-6"
		>
			<div>
				<p className={cn(KICKER, "text-muted-foreground")}>Before you ask</p>
				<h2
					className={cn(
						DISPLAY,
						"mt-2 text-[clamp(2.25rem,8.5cqw,4.75rem)] leading-[0.9]"
					)}
					id="questions-title"
				>
					Asked a lot.
				</h2>
				<p className="mt-4 max-w-sm text-muted-foreground leading-relaxed">
					The docs go deeper on every system, with the real numbers.
				</p>
				<Link
					className={cn(
						"mt-4 inline-flex items-center gap-2 font-bold text-[var(--tl-titan-text)] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring",
						TAP_TALL
					)}
					href={DOCS_URL}
				>
					Read the docs
					<ArrowRightIcon aria-hidden="true" className="size-4" />
				</Link>
			</div>
			<div className="border-foreground border-b-4">
				{QUESTIONS.map((entry) => (
					<LandingQuestion key={entry.question} question={entry.question}>
						{entry.answer}
					</LandingQuestion>
				))}
			</div>
		</section>
	);
}
