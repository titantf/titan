"use client";

// One legend up close, for the roster of seven (legends-seven.tsx): their
// player model on the 3D stage in the loadout they really wear (drag turns
// it), then who they are, their power, their signature skill (#867), their
// kit and, while the hunt is on, how the fight with them stands and who hit
// them hardest. Beside the roster on wide screens, in a bottom drawer on
// phones.

import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import type { MercSpec } from "@hype/tf-stage";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { ClassIcon } from "@/components/core/class-icon";
import { Num } from "@/components/core/num";
import { PlayerName } from "@/components/flair/player-name";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { LoadingBox } from "@/components/site/skullet";
import { classTitle } from "@/components/tf2/classes";
import { BACKDROP } from "@/components/tf2/merc-poster";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import type { MercStageState } from "@/components/tf2/merc-stage-view";
import { useCatalog } from "@/components/tf2/use-catalog";
import { useStill3d } from "@/hooks/use-lite";
import { LegendsHuntTime } from "./legends-hunt-time";
import type { RosterEntry } from "./legends-roster";
import type { SevenLegend } from "./legends-seven-data";
import { sevenSpec } from "./legends-seven-spec";
import {
	signatureOf,
	signatureTiming,
	signatureWarning,
} from "./legends-signature";

const TEAM_COLOUR = {
	blu: "var(--tf2-blu)",
	red: "var(--tf2-red)",
} as const;

/** The stage's backdrop and shimmer in the legend's team colour. */
function teamStyle(team: RosterEntry["team"]): CSSProperties {
	return {
		...BACKDROP,
		"--brand": TEAM_COLOUR[team],
		"--brand-foreground": "var(--tf2-tan)",
		"--skullet-base": "rgb(235 226 202 / 0.12)",
		"--skullet-highlight": "rgb(235 226 202 / 0.24)",
	} as CSSProperties;
}

/** The legend on the 3D stage, in their loadout. One canvas, made once. */
function SevenStage({ legend }: { legend: SevenLegend }) {
	const { catalog, state: catalogState } = useCatalog(legend.cls);
	const [stage, setStage] = useState<MercStageState>("loading");
	const spec = useMemo(
		(): MercSpec | null => (catalog ? sevenSpec(catalog, legend) : null),
		[catalog, legend]
	);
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
		<>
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
					<LoadingBox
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
					<ClassIcon className="size-12" tfClass={legend.cls} />
					<p>The 3D model could not be drawn here.</p>
				</div>
			) : null}
			{failed ? null : (
				<p aria-hidden="true" className="rotl-seven-hint">
					Drag to turn
				</p>
			)}
		</>
	);
}

/** The legend's picture, while the 3D stage is off or has no loadout. */
function UpCloseStill({ entry }: { entry: RosterEntry }) {
	if (!entry.poster) {
		return null;
	}
	return (
		// biome-ignore lint/performance/noImgElement: a cut-out with see-through edges, already sized.
		<img
			alt=""
			className="rotl-seven-still"
			data-cutout={entry.seven ? "" : undefined}
			decoding="async"
			height={1000}
			src={entry.poster}
			width={640}
		/>
	);
}

/** The stage: 3D when the loadout is known, else the legend's picture. */
function UpCloseStage({
	entry,
	live3d,
}: {
	entry: RosterEntry;
	live3d: boolean;
}) {
	const { hold, offer, show } = useStill3d();
	return (
		<div
			className="rotl-seven-stage"
			data-team={entry.team}
			style={teamStyle(entry.team)}
		>
			<span aria-hidden="true" className="rotl-seven-stage-numeral">
				{entry.numeral}
			</span>
			{entry.seven && live3d && !hold ? (
				<SevenStage legend={entry.seven} />
			) : (
				<UpCloseStill entry={entry} />
			)}
			{offer && entry.seven && live3d ? (
				<ShowIn3dButton onClick={show} />
			) : null}
		</div>
	);
}

/** Share of the pool left, 0 to 100. */
const healthPercent = (health: number, maxHealth: number) =>
	maxHealth > 0
		? Math.min(100, Math.max(0, (Math.max(0, health) / maxHealth) * 100))
		: 0;

/** Where the fight with this legend stands, in a line and a bar. */
function UpCloseState({ entry }: { entry: RosterEntry }) {
	const { live } = entry;
	if (!live) {
		return null;
	}
	if (live.status === "asleep") {
		return (
			<p className="rotl-up-state">
				Wakes <LegendsHuntTime value={live.wakesAt} />
			</p>
		);
	}
	if (live.status === "beaten") {
		return (
			<p className="rotl-up-state">
				Beaten
				{live.beatenAt ? (
					<>
						{" "}
						<LegendsHuntTime value={live.beatenAt} />
					</>
				) : null}
				{live.finalBlow ? `. Final blow: ${live.finalBlow.name}` : null}
			</p>
		);
	}
	const health = Math.max(0, live.health);
	const text = `${fullNumber(health)} of ${fullNumber(live.maxHealth)}`;
	const short = `${compactNumber(health)} of ${compactNumber(live.maxHealth)}`;
	return (
		<div className="rotl-up-health">
			<p className="rotl-up-state">
				{live.status === "awake"
					? "Awake now"
					: "Got away. The season ended before anyone knocked it down."}
			</p>
			<div
				aria-label={`${live.name}: health left`}
				aria-valuemax={live.maxHealth}
				aria-valuemin={0}
				aria-valuenow={Math.min(health, live.maxHealth)}
				aria-valuetext={`${text} health left`}
				className="rotl-up-bar"
				role="progressbar"
			>
				<span style={{ width: `${healthPercent(health, live.maxHealth)}%` }} />
			</div>
			<p aria-hidden="true" className="rotl-up-numbers" title={text}>
				{short} health left
			</p>
		</div>
	);
}

/** Who hit this legend hardest, while the hunt keeps a board. */
function UpCloseTop({ entry }: { entry: RosterEntry }) {
	const top = entry.live?.top ?? [];
	if (top.length === 0) {
		return null;
	}
	return (
		<div className="rotl-up-top">
			<h4 className="rotl-up-label">Hardest hitters</h4>
			<ol>
				{top.map((row) => (
					<li key={row.steamId}>
						<span className="rotl-up-top-rank">{row.rank}</span>
						<span className="rotl-up-top-name">
							<PlayerName>{row.name}</PlayerName>
						</span>
						<span className="rotl-up-top-damage">
							<Num value={row.damage} />
						</span>
					</li>
				))}
			</ol>
		</div>
	);
}

/** Their signature skill: what it does, the game's warning and how often. */
function UpCloseSignature({ entry }: { entry: RosterEntry }) {
	const signature = signatureOf(entry.seven?.powerKey);
	if (!signature) {
		return null;
	}
	const warning = signatureWarning(signature, entry.numeral, entry.name);
	return (
		<div className="rotl-up-power">
			<p className="rotl-up-label">Signature skill: {signature.name}</p>
			<p>{signature.text}</p>
			<p className="rotl-up-note">Warning in game: “{warning}”</p>
			<p className="rotl-up-note">{signatureTiming(signature)}</p>
		</div>
	);
}

/**
 * The picked legend up close. `inSheet` drops the big name (the drawer's
 * title says it) and makes the stage shorter, so the drawer shows the copy.
 * `live3d` draws the WebGL stage; off, the poster stands in for it.
 */
export function LegendUpClose({
	entry,
	inSheet = false,
	live3d,
}: {
	entry: RosterEntry;
	inSheet?: boolean;
	live3d: boolean;
}) {
	const { seven } = entry;
	const weapons =
		entry.live && entry.live.weapons.length > 0
			? entry.live.weapons
			: (seven?.weapons.map((w) => w.name) ?? []);
	const power = entry.live?.power || seven?.power.text;
	return (
		<article
			aria-label={`${entry.name} up close`}
			className="rotl-up"
			data-in-sheet={inSheet ? "" : undefined}
			data-team={entry.team}
		>
			<UpCloseStage entry={entry} live3d={live3d} />
			<div className="rotl-up-body">
				<p className="rotl-up-kicker">
					Legend {entry.numeral}
					<span data-team={entry.team}>
						{entry.team === "red" ? "RED" : "BLU"}
					</span>
					{entry.classLabel ? <span>{entry.classLabel}</span> : null}
				</p>
				{inSheet ? null : <h3 className="rotl-up-name">{entry.name}</h3>}
				<UpCloseState entry={entry} />
				{seven ? <p className="rotl-up-stat">{seven.stat}</p> : null}
				{power ? (
					<div className="rotl-up-power">
						<p className="rotl-up-label">
							Power{seven ? `: ${seven.power.name}` : ""}
						</p>
						<p>{power}</p>
					</div>
				) : null}
				<UpCloseSignature entry={entry} />
				{weapons.length > 0 || (seven?.cosmetics.length ?? 0) > 0 ? (
					<dl className="rotl-up-kit">
						{weapons.length > 0 ? (
							<div>
								<dt className="rotl-up-label">Carries</dt>
								<dd>{weapons.join(", ")}</dd>
							</div>
						) : null}
						{seven && seven.cosmetics.length > 0 ? (
							<div>
								<dt className="rotl-up-label">Wears</dt>
								<dd>{seven.cosmetics.map((c) => c.name).join(", ")}</dd>
							</div>
						) : null}
					</dl>
				) : null}
				<UpCloseTop entry={entry} />
			</div>
		</article>
	);
}
