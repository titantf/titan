"use client";

// Chapter I, the seven legends: seven of Titan's best known players, back as
// the season's bosses. First a wall of seven posters (their real player
// models, saved once from the site's own TF2 stage, on their team colour,
// each with their power and one real number), then the picked legend up
// close: one stage (one WebGL canvas) draws them full body in the loadout
// they wear; drag turns the merc, a click spins it. While the hunt is open
// its live cards come first (children).

import { type MercSpec, outfitFor } from "@hype/tf-stage";
import dynamic from "next/dynamic";
import {
	type CSSProperties,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { SkeletonBox } from "skullet/react";

import { ClassIcon } from "@/components/servers/player-faces";
import { classTitle } from "@/components/tf2/classes";
import { BACKDROP } from "@/components/tf2/merc-poster";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { useCatalog } from "@/components/tf2/use-catalog";
import { SEVEN, type SevenLegend } from "./legends-seven-data";

const MercStageView = dynamic(
	() => import("@/components/tf2/merc-stage-view").then((m) => m.MercStageView),
	{ loading: () => null, ssr: false }
);

const TEAM_COLOUR = {
	blu: "var(--tf2-blu)",
	red: "var(--tf2-red)",
} as const;

/** The stage's backdrop and shimmer in the legend's team colour. */
function teamStyle(team: SevenLegend["team"]): CSSProperties {
	return {
		...BACKDROP,
		"--brand": TEAM_COLOUR[team],
		"--brand-foreground": "var(--tf2-tan)",
		"--skullet-base": "rgb(235 226 202 / 0.12)",
		"--skullet-highlight": "rgb(235 226 202 / 0.24)",
	} as CSSProperties;
}

function SevenStage({ legend }: { legend: SevenLegend }) {
	const { catalog, state: catalogState } = useCatalog(legend.cls);
	const [stage, setStage] = useState<MercStageState>("loading");
	const spec = useMemo((): MercSpec | null => {
		if (!catalog) {
			return null;
		}
		const picks = [...legend.weapons, ...legend.cosmetics].map((i) => i.pick);
		const outfit = outfitFor(catalog, picks, legend.held);
		return {
			cls: legend.cls,
			items: outfit.items,
			pose: outfit.held ?? legend.held,
			team: legend.team,
			unusual: legend.unusual,
		};
	}, [catalog, legend]);
	// The last merc drawn stays on the stage while the next one's catalog
	// loads, so the canvas is made once.
	const [shown, setShown] = useState<MercSpec | null>(null);
	useEffect(() => {
		if (spec) {
			setShown(spec);
		}
	}, [spec]);

	const failed = catalogState === "failed" || stage === "failed";
	const loading =
		!failed && (spec === null || shown !== spec || stage === "loading");

	return (
		<div
			className="rotl-seven-stage"
			data-team={legend.team}
			style={teamStyle(legend.team)}
		>
			<span aria-hidden="true" className="rotl-seven-stage-numeral">
				{legend.numeral}
			</span>
			{shown ? (
				<MercStageView
					className="rotl-seven-canvas"
					label={`${legend.name}, ${classTitle(shown.cls)}, in their loadout`}
					onState={setStage}
					spec={shown}
				/>
			) : null}
			{loading ? (
				<>
					<SkeletonBox
						className="rotl-seven-cover"
						height="100%"
						radius={0}
						width="100%"
					/>
					<span className="sr-only" role="status">
						Getting {legend.name} dressed
					</span>
				</>
			) : null}
			{failed ? (
				<div className="rotl-seven-cover rotl-seven-failed">
					<ClassIcon className="rotl-seven-failed-icon" tfClass={legend.cls} />
					<p>The 3D model could not be drawn here.</p>
				</div>
			) : null}
			{failed ? null : (
				<p aria-hidden="true" className="rotl-seven-hint">
					Drag to turn
				</p>
			)}
		</div>
	);
}

function SevenCard({ legend }: { legend: SevenLegend }) {
	return (
		<div aria-live="polite" className="rotl-seven-card" role="status">
			<p className="rotl-seven-card-numeral">Legend {legend.numeral}</p>
			<h3 className="rotl-seven-card-name">{legend.name}</h3>
			<p className="rotl-seven-chips">
				<span className="rotl-seven-chip" data-team={legend.team}>
					{legend.team === "red" ? "RED" : "BLU"}
				</span>
				<span className="rotl-seven-chip">{classTitle(legend.cls)}</span>
			</p>
			<p className="rotl-seven-stat">{legend.stat}</p>
			<div className="rotl-seven-power">
				<p className="rotl-seven-power-label">Power</p>
				<p className="rotl-seven-power-name">{legend.power.name}</p>
				<p className="rotl-seven-power-text">{legend.power.text}</p>
			</div>
			<dl className="rotl-seven-kit">
				<div>
					<dt>Carries</dt>
					<dd>{legend.weapons.map((w) => w.name).join(", ")}</dd>
				</div>
				{legend.cosmetics.length > 0 ? (
					<div>
						<dt>Wears</dt>
						<dd>{legend.cosmetics.map((c) => c.name).join(", ")}</dd>
					</div>
				) : null}
			</dl>
		</div>
	);
}

/** Each poster's lean on the wall, in degrees, I to VII. */
const TILT = [-2.2, 1.6, -1.2, 2.1, -1.7, 1.2, -2.4] as const;

/** One legend's poster: a button that brings them up close below. */
function SevenPoster({
	legend,
	onPick,
	picked,
	tilt,
}: {
	legend: SevenLegend;
	onPick: () => void;
	picked: boolean;
	tilt: number;
}) {
	return (
		<button
			aria-controls="rotl-up-close"
			aria-pressed={picked}
			className="rotl-poster"
			data-team={legend.team}
			onClick={onPick}
			style={
				{ "--len": legend.name.length, "--tilt": `${tilt}deg` } as CSSProperties
			}
			type="button"
		>
			<span aria-hidden="true" className="rotl-poster-numeral">
				{legend.numeral}
			</span>
			{/* biome-ignore lint/performance/noImgElement: a cut-out with see-through edges, already sized. */}
			<img
				alt=""
				className="rotl-poster-merc"
				decoding="async"
				height={1000}
				loading="lazy"
				src={legend.poster}
				width={640}
			/>
			<span className="rotl-poster-copy">
				<span className="rotl-poster-name">{legend.name}</span>
				<span className="rotl-poster-tags">
					<span>{classTitle(legend.cls)}</span>
					<span>{legend.power.name}</span>
					<span>{legend.tag}</span>
				</span>
			</span>
			<span aria-hidden="true" className="rotl-poster-ribbon">
				Up close
			</span>
		</button>
	);
}

/**
 * Chapter I of the update page. `hunting` swaps the title for the fight
 * while Defeat the 7 Legends is open, and `children` (the hunt's live
 * cards) go between the title and the posters.
 */
export function LegendsSeven({
	children,
	hunting = false,
}: {
	children?: ReactNode;
	hunting?: boolean;
}) {
	const [pickedId, setPickedId] = useState(SEVEN[0].id);
	const picked = SEVEN.find((l) => l.id === pickedId) ?? SEVEN[0];
	const upClose = useRef<HTMLDivElement>(null);

	/** Pick a legend; bring the stage into view when it is off screen. */
	const pick = (id: string) => {
		setPickedId(id);
		const box = upClose.current?.getBoundingClientRect();
		if (box && (box.top > window.innerHeight * 0.6 || box.bottom < 0)) {
			const still = window.matchMedia("(prefers-reduced-motion: reduce)");
			upClose.current?.scrollIntoView({
				behavior: still.matches ? "auto" : "smooth",
				block: "start",
			});
		}
	};

	return (
		<section
			aria-labelledby="rotl-seven-title"
			className="rotl-seven"
			data-hunt={hunting ? "" : undefined}
			id="legends"
		>
			<div className="rotl-seven-inner">
				<header className="rotl-seven-head">
					<p className="rotl-chapter-kicker">
						<span className="rotl-numeral">I</span> The seven legends
					</p>
					<h2 className="rotl-band-title" id="rotl-seven-title">
						{hunting ? (
							"Seven legends are back. Knock them down."
						) : (
							<>
								Seven <mark className="rotl-tag">legends</mark> are back
							</>
						)}
					</h2>
					<p className="rotl-seven-lede">
						Seven of the biggest names in Titan history return this winter as
						bosses, each in the loadout they really wear and each with a power
						of their own.
					</p>
				</header>

				{children}

				<ol aria-label="The seven legends" className="rotl-wall">
					{SEVEN.map((legend, i) => (
						<li key={legend.id}>
							<SevenPoster
								legend={legend}
								onPick={() => pick(legend.id)}
								picked={legend.id === picked.id}
								tilt={TILT[i] ?? 0}
							/>
						</li>
					))}
				</ol>

				<div className="rotl-seven-body" id="rotl-up-close" ref={upClose}>
					<SevenStage legend={picked} />
					<SevenCard legend={picked} />
				</div>
			</div>
		</section>
	);
}
