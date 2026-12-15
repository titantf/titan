import type { AdventState } from "@hype/contracts/advent";
import type { LegendsHunt as Hunt } from "@hype/contracts/legends-hunt";
import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { OpenSection } from "@/components/core/open-section";
import { PAGE_FLUSH } from "@/components/site/page-header";

import {
	featuredAdvent,
	LegendsAdvent,
	LegendsAdventPill,
} from "./legends-advent";
import { ChapterArt } from "./legends-art";
import { LegendsChapter } from "./legends-chapter";
import { LegendsComic } from "./legends-comic";
import { CHAPTERS, chapterCopy, UPDATE_NAME } from "./legends-data";
import { LegendsHeroScene } from "./legends-hero-scene";
import { LegendsHunt } from "./legends-hunt";
import { LegendsMore } from "./legends-more";
import { LegendsNav, type NavStop } from "./legends-nav";
import { LegendsNotes } from "./legends-notes";
import { LegendsSeven } from "./legends-seven";
import { SEVEN } from "./legends-seven-data";
import { LegendsThenNow } from "./legends-then-now";
import { LegendsTrailer } from "./legends-trailer";
import "./legends.css";
import "./legends-story.css";
import "./legends-strip.css";
import "./legends-then-now.css";
import "./legends-trailer.css";
import "./legends-hunt.css";
import "./legends-fight.css";
import "./legends-more.css";
import "./legends-advent.css";
import "./legends-seven-wall.css";
import "./legends-seven.css";
import "./legends-art.css";

/** Embers rising from the gate: fixed spots, staggered starts. */
const EMBERS = Array.from({ length: 24 }, (_, i) => ({
	delay: `${(i * 0.83) % 7}s`,
	left: `${30 + ((i * 37) % 40)}%`,
	size: `${3 + (i % 3)}px`,
}));

const STOPS: readonly NavStop[] = [
	{ id: "trailer", label: "Trailer" },
	{ id: "prologue", label: "Prologue" },
	{ id: "legends", label: "The Seven", numeral: "I" },
	{ id: "advent", label: "Advent" },
	{ id: "then-now", label: "Then and now" },
	...CHAPTERS.map((c) => ({ id: c.id, label: c.nav, numeral: c.numeral })),
	{ id: "more", label: "And more" },
	{ id: "notes", label: "Update notes" },
];

/**
 * The update page of Return of the Legends, the 2026 major update. Built
 * like a Valve major update page: a full-screen illustrated opening, a comic
 * that tells the story, a wall of the seven legends, a poster from a real
 * Titan screenshot per feature, and the plain update notes at the end. It spans the full width
 * of the window (`data-shell-wide`), away from the site's content column.
 * `festiveOpen` (lib/festive-contracts.ts) adds the festive contracts and
 * Santa Hat 2026 while the season's API offers them. `hunt`
 * (lib/legends-hunt.ts) turns chapter I into Defeat the 7 Legends while the
 * hunt's API serves it open; the legends' posters stay under it either way.
 * `advent` (GET /api/advent) features the advent calendar under the hero and
 * in its own band after the legends while the season runs.
 */
export function LegendsPage({
	advent = null,
	festiveOpen,
	hunt = null,
}: {
	advent?: AdventState | null;
	festiveOpen: boolean;
	hunt?: Hunt | null;
}) {
	const stops = featuredAdvent(advent)
		? STOPS
		: STOPS.filter((stop) => stop.id !== "advent");
	return (
		<article className="rotl" data-shell-wide="" {...PAGE_FLUSH}>
			<LegendsNav stops={stops} />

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
					<div className="rotl-hero-tags">
						<p className="rotl-kicker">Titan · Winter 2026</p>
						<p className="rotl-stamp">Major update</p>
					</div>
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
					<LegendsAdventPill state={advent} />
				</div>
				<ul aria-label="The seven legends" className="rotl-hero-fan">
					{SEVEN.map((legend) => (
						<li data-team={legend.team} key={legend.id}>
							<a href="#legends">
								{legend.poster ? (
									// biome-ignore lint/performance/noImgElement: a cut-out with see-through edges, already sized.
									<img
										alt=""
										decoding="async"
										height={1000}
										src={legend.poster}
										width={640}
									/>
								) : (
									<span aria-hidden="true" className="rotl-hero-fan-mark">
										?
									</span>
								)}
								<span className="rotl-hero-fan-name">{legend.name}</span>
							</a>
						</li>
					))}
				</ul>
				<ol aria-label="In this update" className="rotl-hero-index">
					<li>
						<a href="#legends">
							<span className="rotl-nav-numeral">I</span>The Seven
						</a>
					</li>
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

			<LegendsTrailer />

			<section
				aria-labelledby="rotl-prologue-title"
				className="rotl-prologue"
				id="prologue"
			>
				<div className="rotl-prologue-head">
					<p className="rotl-chapter-kicker">Prologue</p>
					<h2 className="rotl-band-title" id="rotl-prologue-title">
						The lights went out. The legends{" "}
						<mark className="rotl-tag">did not.</mark>
					</h2>
				</div>
				<LegendsComic />
			</section>

			<LegendsSeven hunting={hunt !== null}>
				{hunt ? <LegendsHunt hunt={hunt} /> : null}
			</LegendsSeven>

			<LegendsAdvent state={advent} />

			<LegendsThenNow />

			{CHAPTERS.map((c, i) => (
				<LegendsChapter
					chapter={chapterCopy(c, festiveOpen)}
					flip={i % 2 === 1}
					key={c.id}
					scene={<ChapterArt festiveOpen={festiveOpen} id={c.id} />}
				/>
			))}

			<LegendsMore />

			<LegendsNotes festiveOpen={festiveOpen} />

			<footer className="rotl-finale">
				<ul aria-label="The seven legends" className="rotl-finale-lineup">
					{SEVEN.map((legend) => (
						<li data-team={legend.team} key={legend.id}>
							{legend.poster ? (
								// biome-ignore lint/performance/noImgElement: a cut-out with see-through edges, already sized.
								<img
									alt={legend.name}
									decoding="async"
									height={1000}
									loading="lazy"
									src={legend.poster}
									width={640}
								/>
							) : (
								<span className="rotl-finale-mystery">
									<span aria-hidden="true">?</span>
									<span className="sr-only">{legend.name}</span>
								</span>
							)}
						</li>
					))}
				</ul>
				<p className="rotl-finale-title rotl-hard">
					The legends are <mark className="rotl-tag">back</mark>
				</p>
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
						href={"/updates?type=patch" as Route}
					>
						All patch notes
					</Link>
				</div>
				<p className="rotl-signoff">
					{UPDATE_NAME}, the Titan major update of winter 2026.
				</p>
			</footer>
		</article>
	);
}
