import "./landing.css";

import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { DOCS_URL } from "@/components/core/docs-link";
import { OpenSection } from "@/components/core/open-section";
import type { BrowserResponse } from "@/components/servers/types";
import { TitanMark } from "@/components/site/logo";
import { SiteFooter } from "@/components/site/site-footer";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { liveTotals } from "@/components/social/home-rail";
import { formatNumber } from "@/lib/format";
import type { Chapters } from "./chapters";
import {
	Chapter,
	ChapterIndex,
	TEAM,
	TickerBand,
	visibleChapters,
} from "./chapters";
import { EarnCalculator } from "./earn-calculator";
import { Hero } from "./hero";
import type { LandingReads } from "./landing-reads";
import { readLanding } from "./landing-reads";
import { LiveBoard } from "./live-board";
import { DISPLAY, KICKER, Print, TextLink } from "./parts";
import { PracticeSafe } from "./practice-safe";
import { ScenesReel } from "./scenes-reel";
import { START_STEPS } from "./start-steps";

/* ------------------------------------------------------------------ */
/* Small parts                                                         */
/* ------------------------------------------------------------------ */

const PAPER = "rounded-[22px] bg-background p-4 text-foreground @2xl:p-6";

function Fact({
	figure,
	rule,
	children,
}: {
	figure: string;
	rule: string;
	children: ReactNode;
}) {
	return (
		<li className={cn("border-t-2 pt-3", rule)}>
			<span className={cn(DISPLAY, "block text-5xl leading-none")}>
				{figure}
			</span>
			<span className="mt-2 block leading-snug font-medium">{children}</span>
		</li>
	);
}

/** A docs figure: the isometric drawing of the system, in both themes. */
function Drawing({
	name,
	alt,
	className,
}: {
	name: "servers" | "economy" | "casino";
	alt: string;
	className?: string;
}) {
	return (
		<div className={className}>
			<Image
				alt={alt}
				className="h-auto w-full dark:hidden"
				height={460}
				src={`/landing/fig-${name}.light.svg`}
				unoptimized
				width={720}
			/>
			<Image
				alt=""
				aria-hidden="true"
				className="hidden h-auto w-full dark:block"
				height={460}
				src={`/landing/fig-${name}.dark.svg`}
				unoptimized
				width={720}
			/>
		</div>
	);
}

/* ------------------------------------------------------------------ */
/* Chapter 01: Play                                                    */
/* ------------------------------------------------------------------ */

/** Shows only while the server list is open (see visibleChapters). */
function Play({
	chapters,
	servers,
}: {
	chapters: Chapters;
	servers: BrowserResponse | null;
}) {
	const { rule } = TEAM.blu;
	return (
		<Chapter
			aside={
				<Print
					alt="A Heavy in a hazard vest drops out of the sky onto a crowd of Mann vs. Machine robots."
					caption="Mann vs. Machine, the Titan way. Community SFM art."
					className="rotate-[1.5deg]"
					src="/landing/x1000.webp"
				/>
			}
			chapters={chapters}
			id="play"
			lead={
				<>
					titan.tf runs Team Fortress 2 servers across Asia, Europe, North and
					South America and Oceania. Pick one from the live list, or type{" "}
					<strong className="rounded-md bg-white px-1.5 py-0.5 text-[var(--tl-blu)]">
						titan
					</strong>{" "}
					into the tag field of the community server browser.
				</>
			}
		>
			<ul className="mt-8 grid gap-x-8 gap-y-5 @2xl:grid-cols-3">
				<Fact figure="+50%" rule={rule}>
					XP for everyone on a quiet server while it fills up. Seeding pays.
				</Fact>
				<Fact figure="2X" rule={rule}>
					Gems and XP on the servers that run the gamemode of the daily raid.
				</Fact>
				<Fact figure="100 ms" rule={rule}>
					Your ping to every server, shown before you join. Green is under 100.
				</Fact>
			</ul>
			<div
				className={cn(
					PAPER,
					"tl-settle mt-8 grid items-center gap-x-8 gap-y-3 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"
				)}
			>
				<Drawing
					alt="A server rack cabinet on a workbench with eight units. The top unit is pulled out and lit."
					name="servers"
				/>
				<LiveBoard servers={servers} />
			</div>
		</Chapter>
	);
}

/* ------------------------------------------------------------------ */
/* Chapter 02: Earn                                                    */
/* ------------------------------------------------------------------ */

const REWARDS = [
	["XP", "Playing, winning rounds, quests and contracts."],
	["Credits", "Earned in game, spent in the item store."],
	["Gems", "One for every 3 minutes on any server."],
	["Lucky coins", "For the lottery and Break the Safe."],
	["Items and chests", "From levelling up, supply drops and events."],
] as const;

function Earn({ chapters }: { chapters: Chapters }) {
	const { rule } = TEAM.ylw;
	return (
		<Chapter
			aside={
				<div className="rounded-[22px] bg-[var(--tl-cream)] p-2 dark:bg-[#131313]">
					<Drawing
						alt="A shop till on a workbench with its cash drawer pulled open. The drawer has three compartments, one for each currency: credits, gems and lucky coins."
						name="economy"
					/>
				</div>
			}
			chapters={chapters}
			id="earn"
			lead="Just being on a server pays: 85 XP every 5 minutes and a gem every 3. Bonuses stack on top of each other, and the longer you stay on one server, the faster it goes."
		>
			<div className="mt-8 grid gap-6 @4xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] @4xl:gap-9">
				<div className={cn(PAPER, "tl-settle min-w-0 self-start")}>
					<EarnCalculator />
				</div>
				<div>
					<h3 className="font-display text-2xl leading-none font-extrabold uppercase">
						Five things you leave with
					</h3>
					<ul className={cn("mt-4 border-b", rule)}>
						{REWARDS.map(([name, how]) => (
							<li
								className={cn(
									"flex items-baseline gap-4 border-t py-2.5",
									rule
								)}
								key={name}
							>
								<span
									className={cn(DISPLAY, "w-40 shrink-0 text-xl leading-none")}
								>
									{name}
								</span>
								<span className="min-w-0 text-[15px] leading-snug font-medium">
									{how}
								</span>
							</li>
						))}
					</ul>
				</div>
			</div>
		</Chapter>
	);
}

/* ------------------------------------------------------------------ */
/* Chapter 03: Risk it                                                 */
/* ------------------------------------------------------------------ */

const GAMES = [
	["Coinflips", "A 50/50 flip between two players, staked with items."],
	["Super Jackpot", "One pot. Your odds follow the value you put in."],
	["Lottery", "Tickets for lucky coins. One is drawn every week."],
	["Break the Safe", "First player to guess the 4-digit PIN takes the pot."],
	["Giveaways", "Free to enter. One random entrant wins."],
] as const;

function RiskIt({ chapters }: { chapters: Chapters }) {
	const { rule } = TEAM.red;
	return (
		<Chapter
			aside={
				<div className="rounded-[22px] bg-[var(--tl-cream)] p-2 dark:bg-[#131313]">
					<Drawing
						alt="A safe on a workbench. Its door has a row of four code wheels above a three-spoke handle, a coin slot on the side and a small sealed strongbox on top."
						name="casino"
					/>
				</div>
			}
			chapters={chapters}
			id="risk-it"
			lead="The arcade runs on items and lucky coins, and every website game that picks a winner at random is provably fair: the outcome is committed and published as a hash before the round starts."
		>
			<div className="mt-8 grid gap-6 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @4xl:gap-9">
				<div>
					<ul className={cn("border-b", rule)}>
						{GAMES.map(([name, how]) => (
							<li
								className={cn(
									"flex flex-col gap-0.5 border-t py-3 @md:flex-row @md:items-baseline @md:gap-4",
									rule
								)}
								key={name}
							>
								<span
									className={cn(DISPLAY, "w-48 shrink-0 text-xl leading-none")}
								>
									{name}
								</span>
								<span className="min-w-0 text-[15px] leading-snug font-medium">
									{how}
								</span>
							</li>
						))}
					</ul>
					<p className="mt-4 text-sm leading-relaxed text-white/85">
						Arcade games are for fun. Only stake items you are happy to lose.
					</p>
					<TextLink className="mt-5" href="/arcade">
						Open the arcade
					</TextLink>
				</div>
				<div className={cn(PAPER, "tl-settle min-w-0 self-start")}>
					<h3 className="font-display mb-4 text-2xl leading-none font-extrabold uppercase">
						Break the Safe, for practice
					</h3>
					<PracticeSafe />
				</div>
			</div>
		</Chapter>
	);
}

/* ------------------------------------------------------------------ */
/* Chapter 04: Belong                                                  */
/* ------------------------------------------------------------------ */

const VOICES = [
	{
		name: "myst",
		role: "Founder, Director",
		text: "We love Titan because it's like our 2nd home.",
	},
	{
		name: "botrot",
		role: "Player",
		text: "I think titan.tf is a great group full of cool gamemodes that are constantly updated. Highly recommended.",
	},
	{
		name: "Sike",
		role: "Retired Moderator",
		text: "Welcome to titan.tf, this place is a gift, let its will set you free.",
	},
] as const;

const PLACES = [
	"Forum",
	"Activity feed",
	"Chat on every server",
	"Events and daily raids",
	"Workshop",
	"Votes",
	"Looking for group",
	"Couples",
] as const;

function Belong({
	chapters,
	registered,
}: {
	chapters: Chapters;
	registered: number | null;
}) {
	return (
		<Chapter
			chapters={chapters}
			id="belong"
			lead="Titan has been around since 2015. People come for a round and stay for the forum arguments, the movie nights and the regulars who greet them by name."
		>
			<ul className="mt-6 flex flex-wrap gap-2">
				{PLACES.map((place) => (
					<li
						className="rounded-full border-2 border-[var(--tl-ink)] px-3.5 py-1.5 text-sm font-bold"
						key={place}
					>
						{place}
					</li>
				))}
			</ul>
			<div className="mt-8 grid items-start gap-4 @2xl:grid-cols-3 @2xl:gap-5">
				<Print
					alt="A crowd of mercenaries in winter hats raising mugs at a party."
					className="rotate-[-2deg]"
					src="/landing/celebrations.webp"
				/>
				<Print
					alt="A Heavy and friends posing in the cafeteria of the Titan headquarters."
					className="@2xl:mt-8 @2xl:rotate-[1.5deg]"
					src="/landing/cafeteria.webp"
				/>
				<Print
					alt="Two mercenaries at a desk with a chessboard, a calculator and a megaphone."
					caption="Meanwhile at titan.tf HQ. SFM by Sarah."
					className="rotate-[-1deg]"
					src="/landing/headquarters.webp"
				/>
			</div>
			<div className="mt-9 grid gap-4 @3xl:grid-cols-3">
				{VOICES.map((voice) => (
					<figure
						className="flex flex-col justify-between gap-4 rounded-[22px] bg-[var(--tl-ink)] p-5 text-[var(--tl-cream)]"
						key={voice.name}
					>
						<blockquote className="text-lg leading-snug font-medium">
							{voice.text}
						</blockquote>
						<figcaption className="text-sm">
							<span className="font-bold">{voice.name}</span>
							<span className="opacity-70">, {voice.role}</span>
						</figcaption>
					</figure>
				))}
			</div>
			<div className="mt-8 flex flex-wrap items-end justify-between gap-5">
				{registered === null ? (
					<span />
				) : (
					<p>
						<span
							className={cn(
								DISPLAY,
								"block text-[clamp(2.5rem,9cqw,5.5rem)] leading-[0.88]"
							)}
						>
							{formatNumber(registered)}
						</span>
						<span className="text-sm font-bold tracking-wider uppercase">
							players signed up so far
						</span>
					</p>
				)}
				<div className="flex flex-wrap gap-3">
					<TextLink href="/activity">See what people post</TextLink>
					<TextLink href="/forum">Open the forum</TextLink>
				</div>
			</div>
		</Chapter>
	);
}

/* ------------------------------------------------------------------ */
/* Start, questions, last call                                         */
/* ------------------------------------------------------------------ */

function Start() {
	return (
		<section
			aria-labelledby="start-title"
			className="px-5 pt-14 pb-4 @2xl:px-10 @2xl:pt-20"
		>
			<p className={cn(KICKER, "text-muted-foreground")}>Ready, set, go</p>
			<h2
				className={cn(
					DISPLAY,
					"mt-2 text-[clamp(2.25rem,8.5cqw,5rem)] leading-[0.9]"
				)}
				id="start-title"
			>
				Start playing now,{" "}
				<span className="text-[var(--tl-titan-text)]">free.</span>
			</h2>
			<ol className="mt-8 grid gap-x-8 gap-y-6 @3xl:grid-cols-3">
				{START_STEPS.map((step, index) => (
					<li className="border-foreground border-t-4 pt-4" key={step.title}>
						<span
							className={cn(
								DISPLAY,
								"block text-6xl leading-none text-[var(--tl-titan-text)]"
							)}
						>
							0{index + 1}
						</span>
						<h3 className="font-display mt-3 text-2xl leading-none font-extrabold uppercase">
							{step.title}
						</h3>
						<p className="text-muted-foreground mt-2 leading-relaxed">
							{step.text}
						</p>
					</li>
				))}
			</ol>
		</section>
	);
}

const QUESTIONS: readonly { answer: ReactNode; question: string }[] = [
	{
		answer: (
			<>
				File a new report, or track the ones you sent, under{" "}
				<Link className="font-semibold underline" href="/tickets">
					Tickets
				</Link>
				. You can also speak up on the forum or on the Discord server.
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
		question: "What is Titan Plus?",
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

function Questions() {
	return (
		<section
			aria-labelledby="questions-title"
			className="grid gap-x-10 gap-y-6 px-5 pt-14 pb-6 @2xl:px-10 @2xl:pt-20 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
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
				<p className="text-muted-foreground mt-4 max-w-sm leading-relaxed">
					The docs go deeper on every system, with the real numbers.
				</p>
				<a
					className="focus-visible:ring-ring mt-4 inline-flex items-center gap-2 font-bold text-[var(--tl-titan-text)] underline-offset-4 outline-none hover:underline focus-visible:ring-2"
					href={`${DOCS_URL}/docs`}
				>
					Read the docs
					<ArrowRightIcon aria-hidden="true" className="size-4" />
				</a>
			</div>
			<div className="border-foreground border-b-4">
				{QUESTIONS.map((entry) => (
					<details
						className="group border-foreground border-t-4"
						key={entry.question}
					>
						<summary className="font-display focus-visible:ring-ring flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-2xl leading-tight font-extrabold uppercase outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
							{entry.question}
							<span
								aria-hidden="true"
								className="relative size-5 shrink-0 before:absolute before:inset-x-0 before:top-1/2 before:h-1 before:-translate-y-1/2 before:bg-current after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 after:bg-current after:transition-transform group-open:after:scale-y-0"
							/>
						</summary>
						<p className="text-muted-foreground max-w-2xl pb-5 leading-relaxed">
							{entry.answer}
						</p>
					</details>
				))}
			</div>
		</section>
	);
}

function LastCall() {
	return (
		<section
			aria-labelledby="last-call-title"
			className="px-3 pt-8 pb-3 @2xl:px-5 @2xl:pb-5"
		>
			<div className="relative isolate overflow-hidden rounded-[28px] bg-[var(--tl-titan)] px-5 pt-9 pb-8 text-[var(--tl-on-titan)] @2xl:px-10 @2xl:pt-14 @2xl:pb-12">
				<TitanMark className="pointer-events-none absolute -right-6 -bottom-24 -z-10 h-[30rem] rotate-12 text-white/45" />
				<h2
					className={cn(
						DISPLAY,
						"max-w-4xl text-[clamp(2.4rem,9.5cqw,6.5rem)] leading-[0.9]"
					)}
					id="last-call-title"
				>
					<OpenSection fallback="Join Titan today." href="/servers">
						Join Titan and start playing today.
					</OpenSection>
				</h2>
				<div className="mt-8 flex flex-wrap items-center gap-3">
					<SteamSignInButton
						callbackURL="/"
						className="h-12 gap-2.5 rounded-full bg-[var(--tl-on-titan)] px-6 text-[15px] font-bold text-[var(--tl-titan)] hover:bg-[var(--tl-on-titan)]/85"
						size="lg"
					/>
					<OpenSection href="/servers">
						<TextLink href="/servers">Browse servers</TextLink>
					</OpenSection>
				</div>
				<div aria-hidden="true" className="tl-stripe mt-10 h-2 rounded-full" />
			</div>
		</section>
	);
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

/**
 * The front page for visitors who are not signed in: what titan.tf is, told
 * in four chapters (play, earn, risk it, belong), then how to start. Live
 * numbers, the server board and the switches come through `reads` (the home
 * page passes the API reads); every rule and rate quoted here is from the
 * public docs.
 */
export async function Landing({ reads }: { reads: LandingReads }) {
	const { home, servers, switches } = await readLanding(reads);
	const totals = liveTotals(servers);
	const registered = home?.stats.totalUsers ?? null;
	// The same `servers` switch that holds /servers off: while no game server
	// is registered, nothing here tells anyone to find or join one.
	const chapters = visibleChapters(switches.servers);

	return (
		// The site's page column (no `data-shell-wide`): centred in the window
		// with the same width as every other page, the hero, the ticker and the
		// chapter nav inside it. The hero starts under the layout's page top at
		// every width, like the first panel of any other page.
		<div className="titan-landing @container">
			<Hero
				players={totals.players}
				registered={registered}
				servers={totals.servers}
				serversOpen={switches.servers}
			/>
			<TickerBand />
			<ChapterIndex chapters={chapters} />
			<Play chapters={chapters} servers={servers} />
			<Earn chapters={chapters} />
			<RiskIt chapters={chapters} />
			<Belong chapters={chapters} registered={registered} />
			<ScenesReel />
			<OpenSection href="/servers">
				<Start />
			</OpenSection>
			<Questions />
			<LastCall />
			<SiteFooter />
		</div>
	);
}
