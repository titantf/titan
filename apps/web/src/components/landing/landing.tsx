import "./landing.css";

import type { MapWeek } from "@hype/contracts/map-week";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { CurrencyText } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { OpenSection } from "@/components/core/open-section";
import { LegendsBanner } from "@/components/legends/legends-banner";
import { MapWeekCard } from "@/components/map-db/shared/map-week-card";
import type { BrowserResponse } from "@/components/servers/types";
import { knownTotals } from "@/components/social/live-servers";
import {
	Chapter,
	ChapterIndex,
	type Chapters,
	TEAM,
	TickerBand,
	visibleChapters,
} from "./chapters";
import { Hero } from "./hero";
import { EarnCalculator, PracticeSafe, ScenesReel } from "./landing-lazy";
import { LandingPhoto } from "./landing-photo";
import { type LandingProps, readLanding } from "./landing-reads";
import { LastCall } from "./last-call";
import { LiveBoard } from "./live-board";
import { DISPLAY, KICKER, Print, TextLink } from "./parts";
import { Questions } from "./questions";
import { startSteps } from "./start-steps";
import { TrailerBand } from "./trailer-band";
import { Wallet } from "./wallet";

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
			<span
				className={cn(
					DISPLAY,
					// Three across on a tablet: "100 ms" stays one line.
					"block @2xl:text-4xl @4xl:text-5xl text-5xl leading-none"
				)}
			>
				{figure}
			</span>
			<span className="mt-2 block font-medium leading-snug">{children}</span>
		</li>
	);
}

/* ------------------------------------------------------------------ */
/* Chapter 01: Play                                                    */
/* ------------------------------------------------------------------ */

/** Shows only while the server list is open (see visibleChapters). */
function Play({
	chapters,
	mapWeek,
	servers,
}: {
	chapters: Chapters;
	mapWeek: MapWeek | null;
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
					Titan runs Team Fortress 2 servers across Asia, Europe, North and
					South America and Oceania. Pick one from the live list, or type{" "}
					<strong className="rounded-md bg-white px-1.5 py-0.5 text-[var(--tl-blu)]">
						titan
					</strong>{" "}
					into the tag field of the community server browser.
				</>
			}
		>
			<ul className="mt-8 grid @2xl:grid-cols-3 gap-x-8 gap-y-5">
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
					"tl-settle mt-8 grid @4xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] grid-cols-1 items-center gap-x-8 gap-y-3"
				)}
			>
				<LandingPhoto name="servers" sizes="(min-width: 1024px) 40vw, 92vw" />
				<LiveBoard servers={servers} />
			</div>
			{mapWeek?.map ? (
				<div className={cn(PAPER, "mt-5")}>
					<MapWeekCard week={mapWeek} />
				</div>
			) : null}
		</Chapter>
	);
}

/* ------------------------------------------------------------------ */
/* Chapter 02: Earn                                                    */
/* ------------------------------------------------------------------ */

/** What else you leave with; the three currencies are the Wallet above. */
const REWARDS = [
	["XP", "Playing, winning rounds and finishing contracts."],
	["Levels", "Every level-up pays credits and a chest."],
	["Items and chests", "From levelling up, supply drops and events."],
] as const;

function Earn({ chapters }: { chapters: Chapters }) {
	const { rule } = TEAM.ylw;
	return (
		<Chapter
			aside={
				<LandingPhoto
					className="tl-settle"
					name="economy"
					sizes="(min-width: 1024px) 420px, 92vw"
				/>
			}
			chapters={chapters}
			id="earn"
			lead={
				<CurrencyText>
					Just being on a server pays: 85 XP every 5 minutes and 1 gem every 3.
					Bonuses stack on top of each other, and the longer you stay on one
					server, the faster it goes.
				</CurrencyText>
			}
		>
			<Wallet />
			<div className="mt-8 grid @4xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] @4xl:gap-9 gap-6">
				<div className={cn(PAPER, "tl-settle min-w-0 self-start")}>
					<EarnCalculator />
				</div>
				<div>
					<h3 className="font-display font-extrabold text-2xl uppercase leading-none">
						And you level up too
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
								<span className="min-w-0 font-medium text-[15px] leading-snug">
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
	["Coinflips", "A 50/50 flip between two players for lucky coins."],
	["Super Jackpot", "One pot of lucky coins, one winner."],
	["Lottery", "Tickets for lucky coins. One is drawn every week."],
	["Break the Safe", "First player to guess the 4-digit PIN takes the pot."],
	["Giveaways", "Free to enter. One random entrant wins."],
] as const;

function RiskIt({ chapters }: { chapters: Chapters }) {
	const { rule } = TEAM.red;
	return (
		<Chapter
			aside={
				<LandingPhoto
					className="tl-settle"
					name="casino"
					sizes="(min-width: 1024px) 420px, 92vw"
				/>
			}
			chapters={chapters}
			id="risk-it"
			lead="The arcade runs on lucky coins you earn by playing, and every website game that picks a winner at random is provably fair: the outcome is committed and published as a hash before the round starts."
		>
			<div className="mt-8 grid @4xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @4xl:gap-9 gap-6">
				<div>
					<ul className={cn("border-b", rule)}>
						{GAMES.map(([name, how]) => (
							<li
								className={cn(
									"flex @md:flex-row flex-col @md:items-baseline @md:gap-4 gap-0.5 border-t py-3",
									rule
								)}
								key={name}
							>
								<span
									className={cn(DISPLAY, "w-48 shrink-0 text-xl leading-none")}
								>
									{name}
								</span>
								<span className="min-w-0 font-medium text-[15px] leading-snug">
									{how}
								</span>
							</li>
						))}
					</ul>
					<p className="mt-4 text-sm text-white/85 leading-relaxed">
						Arcade games are for fun. They never take your items or credits as a
						stake.
					</p>
					<TextLink className="mt-5" href="/arcade">
						Open the arcade
					</TextLink>
				</div>
				<div className={cn(PAPER, "tl-settle min-w-0 self-start")}>
					<h3 className="mb-4 font-display font-extrabold text-2xl uppercase leading-none">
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
	"Posts",
	"Chat on every server",
	"Events and daily raids",
	"Workshop",
	"Votes",
	"Parties",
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
						className="rounded-full border-2 border-[var(--tl-ink)] px-3.5 py-1.5 font-bold text-sm"
						key={place}
					>
						{place}
					</li>
				))}
			</ul>
			<div className="mt-8 grid @2xl:grid-cols-3 items-start @2xl:gap-5 gap-4">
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
					caption="Meanwhile at Titan HQ. SFM by AstralFaif."
					className="rotate-[-1deg]"
					src="/landing/headquarters.webp"
				/>
			</div>
			<div className="mt-9 grid @3xl:grid-cols-3 gap-4">
				{VOICES.map((voice) => (
					<figure
						className="flex flex-col justify-between gap-4 rounded-[22px] bg-[var(--tl-ink)] p-5 text-[var(--tl-cream)]"
						key={voice.name}
					>
						<blockquote className="font-medium text-lg leading-snug">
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
							<Num value={registered} />
						</span>
						<span className="font-bold text-sm uppercase tracking-wider">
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
/* Start, last call                                                    */
/* ------------------------------------------------------------------ */

function Start({ signedIn }: { signedIn: boolean }) {
	return (
		<section
			aria-labelledby="start-title"
			className="@2xl:px-10 px-5 @2xl:pt-20 pt-14 pb-4"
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
			<ol className="mt-8 grid @3xl:grid-cols-3 gap-x-8 gap-y-6">
				{startSteps(signedIn).map((step, index) => (
					<li className="border-foreground border-t-4 pt-4" key={step.title}>
						<span
							className={cn(
								DISPLAY,
								"block text-6xl text-[var(--tl-titan-text)] leading-none"
							)}
						>
							0{index + 1}
						</span>
						<h3 className="mt-3 font-display font-extrabold text-2xl uppercase leading-none">
							{step.title}
						</h3>
						<p className="mt-2 text-muted-foreground leading-relaxed">
							{step.text}
						</p>
					</li>
				))}
			</ol>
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
 * public docs. Signed-in players read it at /about (`viewer`), with their
 * own pages where a visitor gets "Sign in with Steam".
 */
export async function Landing({
	arcade = true,
	reads,
	viewer = null,
}: LandingProps) {
	const { home, legends, mapWeek, servers, switches } =
		await readLanding(reads);
	// The request's clock, for the hunt strip's "wakes in".
	const nowMs = Date.now();
	const registered = home?.stats.totalUsers ?? null;
	// The same `servers` switch that holds /servers off: while no game server
	// is registered, nothing here tells anyone to find or join one.
	const chapters = visibleChapters(switches.servers, arcade);

	return (
		// The site's page column (no `data-shell-wide`), like every other page:
		// the hero starts under the page top, the bands and chapters inside it.
		<div className="titan-landing @container">
			<Hero
				live={switches.servers ? knownTotals(servers) : null}
				registered={registered}
				serversOpen={switches.servers}
				viewer={viewer}
			/>
			{legends ? (
				<LegendsBanner
					className="@2xl:mx-5 mx-3 @2xl:mt-5 mt-3 @2xl:mb-0 mb-3"
					hunt={legends}
					nowMs={nowMs}
				/>
			) : null}
			<TrailerBand />
			<TickerBand />
			<ChapterIndex chapters={chapters} />
			<Play chapters={chapters} mapWeek={mapWeek} servers={servers} />
			<Earn chapters={chapters} />
			{arcade ? <RiskIt chapters={chapters} /> : null}
			<Belong chapters={chapters} registered={registered} />
			<ScenesReel wallHref="/weare" />
			<OpenSection href="/servers">
				<Start signedIn={viewer !== null} />
			</OpenSection>
			<Questions />
			<LastCall viewer={viewer} />
		</div>
	);
}
