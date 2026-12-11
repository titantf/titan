import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { OpenSection } from "@/components/core/open-section";
import { PAGE_FLUSH } from "@/components/site/page-header";

import { LegendsChapter } from "./legends-chapter";
import { LegendsComic } from "./legends-comic";
import type { ChapterScene } from "./legends-data";
import { CHAPTERS, chapterCopy, UPDATE_NAME } from "./legends-data";
import { LegendsHall } from "./legends-hall";
import { LegendsHeroScene } from "./legends-hero-scene";
import type { NavStop } from "./legends-nav";
import { LegendsNav } from "./legends-nav";
import { LegendsNotes } from "./legends-notes";
import { LegendsThenNow } from "./legends-then-now";
import { LoadoutScene } from "./scenes/loadout-scene";
import { ServersScene } from "./scenes/servers-scene";
import { TauntsScene } from "./scenes/taunts-scene";
import { WinterScene } from "./scenes/winter-scene";
import "./legends.css";
import "./legends-story.css";
import "./legends-strip.css";
import "./legends-then-now.css";

/** Embers rising from the gate: fixed spots, staggered starts. */
const EMBERS = Array.from({ length: 24 }, (_, i) => ({
	delay: `${(i * 0.83) % 7}s`,
	left: `${30 + ((i * 37) % 40)}%`,
	size: `${3 + (i % 3)}px`,
}));

/** Each chapter's big playable scene; the winter one plays the festive contracts while they are open. */
const SCENES: Record<ChapterScene, (festiveOpen: boolean) => ReactNode> = {
	loadout: () => <LoadoutScene />,
	servers: () => <ServersScene />,
	taunts: () => <TauntsScene />,
	winter: (festiveOpen) => <WinterScene festiveOpen={festiveOpen} />,
};

const STOPS: readonly NavStop[] = [
	{ id: "prologue", label: "Prologue" },
	{ id: "hall", label: "The Hall", numeral: "I" },
	{ id: "then-now", label: "Then and now" },
	...CHAPTERS.map((c) => ({ id: c.id, label: c.nav, numeral: c.numeral })),
	{ id: "notes", label: "Update notes" },
];

/**
 * The update page of Return of the Legends, the 2026 major update. Built
 * like a Valve major update page: a full-screen illustrated opening, a comic
 * that tells the story, an interactive hall, one big playable scene per
 * feature, and the plain update notes at the end. It spans the full width
 * of the window (`data-shell-wide`), away from the site's content column.
 * `festiveOpen` (lib/festive-contracts.ts) adds the festive contracts and
 * Santa Hat 2026 while the season's API offers them.
 */
export function LegendsPage({ festiveOpen }: { festiveOpen: boolean }) {
	return (
		<article className="rotl" data-shell-wide="" {...PAGE_FLUSH}>
			<LegendsNav stops={STOPS} />

			<header className="rotl-hero" id="rotl-top">
				<LegendsHeroScene />
				<div aria-hidden="true" className="rotl-embers">
					{EMBERS.map((e) => (
						<span
							key={`${e.left}-${e.delay}`}
							style={{
								animationDelay: e.delay,
								height: e.size,
								left: e.left,
								width: e.size,
							}}
						/>
					))}
				</div>
				<div className="rotl-hero-copy">
					<p className="rotl-kicker">
						The titan.tf major update of winter 2026
					</p>
					<h1 className="rotl-title">
						<span className="rotl-title-top">Return of the</span>
						<span className="rotl-title-main">Legends</span>
					</h1>
					<p className="rotl-lede">
						The gate is open. The banners are back up.{" "}
						<OpenSection fallback="The hats are new." href="/servers">
							The servers are warm and the hats are new.
						</OpenSection>
					</p>
					<div className="rotl-actions">
						<OpenSection href="/servers">
							<Link
								className="rotl-button rotl-button--gold"
								href={"/servers" as Route}
							>
								Play now
								<ArrowRightIcon aria-hidden="true" className="size-4" />
							</Link>
						</OpenSection>
						<a className="rotl-button rotl-button--ghost" href="#prologue">
							Read the story
							<ArrowDownIcon aria-hidden="true" className="size-4" />
						</a>
					</div>
				</div>
				<ol aria-label="In this update" className="rotl-hero-index">
					{CHAPTERS.map((c) => (
						<li key={c.id}>
							<a href={`#${c.id}`}>
								<span className="rotl-nav-numeral">{c.numeral}</span>
								{c.nav}
							</a>
						</li>
					))}
				</ol>
			</header>

			<section
				aria-labelledby="rotl-prologue-title"
				className="rotl-prologue"
				id="prologue"
			>
				<div className="rotl-prologue-head">
					<p className="rotl-chapter-kicker">Prologue</p>
					<h2 className="rotl-band-title" id="rotl-prologue-title">
						The lights went out. The legends did not.
					</h2>
				</div>
				<LegendsComic />
			</section>

			<section
				aria-labelledby="rotl-hall-title"
				className="rotl-hall-band"
				id="hall"
			>
				<div className="rotl-hall-head">
					<p className="rotl-chapter-kicker">
						<span className="rotl-numeral">I</span> The hall of legends
					</p>
					<h2 className="rotl-band-title" id="rotl-hall-title">
						Seven updates made titan. Raise their banners.
					</h2>
				</div>
				<LegendsHall />
			</section>

			<LegendsThenNow />

			{CHAPTERS.map((c, i) => (
				<LegendsChapter
					chapter={chapterCopy(c, festiveOpen)}
					flip={i % 2 === 1}
					key={c.id}
					scene={SCENES[c.id](festiveOpen)}
				/>
			))}

			<LegendsNotes festiveOpen={festiveOpen} />

			<footer className="rotl-finale">
				<p className="rotl-finale-title rotl-hard">The legends are back</p>
				<div className="rotl-actions rotl-actions--center">
					<OpenSection href="/servers">
						<Link
							className="rotl-button rotl-button--gold"
							href={"/servers" as Route}
						>
							Find a server
							<ArrowRightIcon aria-hidden="true" className="size-4" />
						</Link>
					</OpenSection>
					<Link
						className="rotl-button rotl-button--ghost"
						href={"/patches" as Route}
					>
						All patch notes
					</Link>
				</div>
				<p className="rotl-signoff">
					{UPDATE_NAME}, the titan.tf major update of 2026.
				</p>
			</footer>
		</article>
	);
}
