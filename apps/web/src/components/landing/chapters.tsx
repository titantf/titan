import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SeasonalSeparator } from "@/components/seasonal/seasonal-separator";
import { DISPLAY, KICKER, LANDING_INSET } from "./parts";

/**
 * The front page's chapters (their team colours and titles), the chapter
 * band itself, the ticker that runs above them and the chapter nav (one tile
 * per chapter shown).
 */

type Team = "blu" | "ylw" | "red" | "grn";

export const TEAM: Record<Team, { block: string; name: string; rule: string }> =
	{
		blu: {
			block: "bg-[var(--tl-blu)] text-white",
			name: "BLU",
			rule: "border-white/25",
		},
		grn: {
			block: "bg-[var(--tl-grn)] text-[var(--tl-ink)]",
			name: "GRN",
			rule: "border-[var(--tl-ink)]/25",
		},
		red: {
			block: "bg-[var(--tl-red)] text-white",
			name: "RED",
			rule: "border-white/25",
		},
		ylw: {
			block: "bg-[var(--tl-ylw)] text-[var(--tl-ink)]",
			name: "YLW",
			rule: "border-[var(--tl-ink)]/25",
		},
	};

const CHAPTERS = [
	{ id: "play", team: "blu", title: "Play" },
	{ id: "earn", team: "ylw", title: "Earn" },
	{ id: "risk-it", team: "red", title: "Risk it" },
	{ id: "belong", team: "grn", title: "Belong" },
] as const satisfies readonly { id: string; team: Team; title: string }[];

type LandingChapter = (typeof CHAPTERS)[number];

export type ChapterId = LandingChapter["id"];

/** The chapters one render shows, in order. */
export type Chapters = readonly LandingChapter[];

/**
 * The chapters to show. "Play" is about the game servers (where they run,
 * how to find them, the live board), so it shows only while the server list
 * is open (the API's `servers` switch); "Risk it" (the arcade) only while
 * the `arcade` kill switch is on; the others number on from 01.
 */
export const visibleChapters = (
	serversOpen: boolean,
	arcadeOn = true
): Chapters =>
	CHAPTERS.filter(
		(chapter) =>
			(serversOpen || chapter.id !== "play") &&
			(arcadeOn || chapter.id !== "risk-it")
	);

/** Grid columns of the chapter tiles on wide screens, by tile count. */
const INDEX_COLUMNS: Record<number, string> = {
	3: "@2xl:grid-cols-3",
	4: "@2xl:grid-cols-4",
};

/** One chapter: a block in its team colour with the number and the title. */
export function Chapter({
	aside,
	chapters,
	children,
	id,
	lead,
}: {
	/** The picture beside the title (wide layouts), under the lead otherwise. */
	aside?: ReactNode;
	chapters: Chapters;
	children: ReactNode;
	id: ChapterId;
	lead: ReactNode;
}) {
	const index = chapters.findIndex((entry) => entry.id === id);
	const chapter = chapters[index];
	if (!chapter) {
		return null;
	}
	const team = TEAM[chapter.team];
	return (
		<section
			aria-labelledby={`${chapter.id}-title`}
			className="scroll-mt-16 @2xl:px-5 px-3 @2xl:pt-5 pt-3"
			id={chapter.id}
		>
			<div
				className={cn(
					"overflow-hidden rounded-[28px] @2xl:px-9 px-5 @2xl:pt-10 pt-7 @2xl:pb-9 pb-6",
					team.block
				)}
			>
				<div className="grid @4xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] items-center gap-x-9 gap-y-6">
					<div>
						<p className={KICKER}>
							Chapter 0{index + 1} <span className="opacity-50">/</span>{" "}
							{team.name}
						</p>
						<h2
							className={cn(
								DISPLAY,
								"mt-3 text-[clamp(3rem,13cqw,8rem)] leading-[0.86]"
							)}
							id={`${chapter.id}-title`}
						>
							{chapter.title}
						</h2>
						<p className="mt-5 max-w-2xl font-medium text-[clamp(1.05rem,2.4cqw,1.3rem)] leading-snug">
							{lead}
						</p>
					</div>
					{aside}
				</div>
				{children}
			</div>
		</section>
	);
}

const TICKER = [
	"100% free to play",
	"Servers on five continents",
	"Opt-in custom content",
	"Loadouts that follow you into the game",
	"Running since 2015",
	"Weekly events",
] as const;

const SQUARES = [
	"bg-[var(--tl-red)]",
	"bg-[var(--tl-blu)]",
	"bg-[var(--tl-ylw)]",
	"bg-[var(--tl-grn)]",
] as const;

/** The running line: what Titan is, in six short claims. Read once by screen readers. */
function Ticker() {
	const line = (hidden: boolean) => (
		<ul aria-hidden={hidden || undefined} className="flex shrink-0">
			{TICKER.map((text, index) => (
				<li className="flex items-center" key={text}>
					<span
						aria-hidden="true"
						className={cn("mx-5 size-3 rotate-45", SQUARES[index % 4])}
					/>
					{text}
				</li>
			))}
		</ul>
	);
	return (
		<div className="overflow-hidden @2xl:rounded-[18px] bg-[var(--tl-ink)] py-3.5 text-[var(--tl-cream)]">
			<div
				className={cn(
					DISPLAY,
					"tl-ticker flex w-max whitespace-nowrap text-xl tracking-[0.08em]"
				)}
			>
				{line(false)}
				{line(true)}
			</div>
		</div>
	);
}

/** The ticker under the hero, with the season's snow piled on its top edge. */
export function TickerBand() {
	return (
		// overflow-x-clip: the snow is wider than the inset ticker; clip its
		// sides only, so it still piles up above the ticker's top edge.
		<div className={cn("relative @2xl:mt-5 overflow-x-clip", LANDING_INSET)}>
			<SeasonalSeparator edge="top" lights={false} />
			<Ticker />
		</div>
	);
}

/** One tile per chapter shown, in the chapter's colour. */
export function ChapterIndex({ chapters }: { chapters: Chapters }) {
	return (
		<nav
			aria-label="Chapters"
			className={cn(
				"grid grid-cols-2 gap-2 @2xl:px-5 px-3 @2xl:pt-5 pt-3",
				INDEX_COLUMNS[chapters.length]
			)}
		>
			{chapters.map((chapter, index) => (
				<a
					className={cn(
						"group @container flex items-end justify-between gap-2 rounded-[18px] px-4 pt-8 pb-3 outline-none transition-transform hover:-translate-y-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
						TEAM[chapter.team].block,
						// Three tiles on a phone: the last one spans the row.
						chapters.length % 2 === 1 &&
							index === chapters.length - 1 &&
							"@2xl:col-span-1 col-span-2"
					)}
					href={`#${chapter.id}`}
					key={chapter.id}
				>
					<span>
						<span className={cn(KICKER, "block text-xs opacity-80")}>
							0{index + 1}
						</span>
						{/* Sized by the tile (16cqw), so "Belong" fits two tiles a row on a
						    phone and four on a tablet; 36px at most. */}
						<span
							className={cn(
								DISPLAY,
								"block text-[clamp(1.25rem,16cqw,2.25rem)] leading-none"
							)}
						>
							{chapter.title}
						</span>
					</span>
					<ArrowDownIcon
						aria-hidden="true"
						className="mb-1 size-5 transition-transform group-hover:translate-y-0.5"
					/>
				</a>
			))}
		</nav>
	);
}
