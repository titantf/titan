"use client";

/**
 * A Fort Fortune map as a scene: the map's sky over its ground, and its five
 * landmarks where its art puts them (./fortune-art). A landmark shows its blueprint until
 * it is built; each stage builds a third of it from the ground up; a damaged
 * one shows its scorched picture with smoke over it. Display only: the pins
 * on the landmarks come from the caller (build, attack, or nothing).
 */
import "./fortune-board.css";

import { fortuneMapById } from "@hype/contracts/fortune-catalog";
import { cn } from "@hype/ui/lib/utils";
import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import {
	FORTUNE_HORIZON,
	FORTUNE_SCENE_RATIO,
	fortuneGroundSrc,
	fortunePieceSrc,
	fortuneSceneArt,
	fortuneSkySrc,
} from "./fortune-art";
import { cssVars, useBumps } from "./fortune-hooks";

export interface FortuneBoardMark {
	damaged: boolean;
	id: string;
	maxStage: number;
	stage: number;
}

/** A one-shot effect on a landmark; `runs` keys it so each one plays once. */
export interface FortuneMarkFx {
	kind: "blocked" | "boom";
	landmarkId: string;
	runs: number;
}

/** One picture from `public/arcade/fortune/`, already sized: served as it is. */
export function FortunePic({
	alt = "",
	className,
	eager = false,
	height,
	src,
	style,
	width,
}: {
	alt?: string;
	className?: string;
	eager?: boolean;
	height: number;
	src: string;
	style?: CSSProperties;
	width: number;
}) {
	return (
		<Image
			alt={alt}
			className={className}
			draggable={false}
			height={height}
			loading={eager ? "eager" : "lazy"}
			src={src}
			style={style}
			unoptimized
			width={width}
		/>
	);
}

const PIC_W = 960;

function Mark({
	eager,
	fx,
	mapId,
	mark,
	pin,
	piece,
	place,
}: {
	eager: boolean;
	fx: FortuneMarkFx | null;
	mapId: string;
	mark: FortuneBoardMark;
	pin: ReactNode;
	piece: { ratio: number; w: number };
	place: { x: number; y: number };
}) {
	const share = mark.maxStage > 0 ? mark.stage / mark.maxStage : 0;
	// A stage that goes up puffs dust; a repair (damaged to whole) too.
	const built = useBumps(mark.stage, (prev, next) => next > prev);
	const repaired = useBumps(mark.damaged, (prev, next) => prev && !next);
	const dust = built + repaired;
	const height = Math.round(PIC_W * piece.ratio);
	return (
		<li
			className="ff-mark"
			data-damaged={mark.damaged ? "" : undefined}
			data-done={share >= 1 ? "" : undefined}
			data-empty={mark.stage === 0 ? "" : undefined}
			style={cssVars({
				"--built": share,
				"--ratio": piece.ratio,
				"--w": piece.w,
				"--x": place.x,
				"--y": place.y,
				"--z": Math.round(place.y),
			})}
		>
			<span aria-hidden="true" className="ff-mark-art">
				<span className="ff-mark-shadow" />
				{share < 1 ? (
					<FortunePic
						className="ff-mark-plan"
						eager={eager}
						height={height}
						src={fortunePieceSrc(mapId, mark.id, "plan")}
						width={PIC_W}
					/>
				) : null}
				<FortunePic
					className="ff-mark-built"
					eager={eager}
					height={height}
					src={fortunePieceSrc(mapId, mark.id, "built")}
					width={PIC_W}
				/>
				{mark.damaged ? (
					<>
						<FortunePic
							className="ff-mark-hit"
							eager={eager}
							height={height}
							src={fortunePieceSrc(mapId, mark.id, "hit")}
							width={PIC_W}
						/>
						<span className="ff-smoke" />
						<span className="ff-embers" />
					</>
				) : null}
				{dust > 0 ? <span className="ff-dust" key={`dust-${dust}`} /> : null}
				{fx?.kind === "boom" ? (
					<span className="ff-boom" key={`boom-${fx.runs}`} />
				) : null}
				{fx?.kind === "blocked" ? (
					<span className="ff-dome" key={`dome-${fx.runs}`} />
				) : null}
			</span>
			{pin}
		</li>
	);
}

/**
 * The scene of `mapId` with `marks` on it. `pin` draws the control on each
 * landmark (or nothing); `fx` plays a one-shot effect on one of them.
 * `children` lie over the scene (an attack's rocket, a raid's crates).
 */
export function FortuneBoard({
	children,
	className,
	eager = false,
	fx = null,
	mapId,
	marks,
	pin,
}: {
	children?: ReactNode;
	className?: string;
	eager?: boolean;
	fx?: FortuneMarkFx | null;
	mapId: string;
	marks: readonly FortuneBoardMark[];
	pin?: (mark: FortuneBoardMark, name: string) => ReactNode;
}) {
	const art = fortuneSceneArt(mapId);
	const map = fortuneMapById(mapId);
	return (
		<div
			className={cn("ff-board", className)}
			data-map={mapId}
			style={cssVars({
				"--ff-ground": art?.ground ?? "#7d6a48",
				"--ff-ground-tex": art ? `url("${fortuneGroundSrc(mapId)}")` : "none",
				"--ff-haze": art?.haze ?? "#c9c2b0",
				"--ff-horizon": FORTUNE_HORIZON,
				"--ff-ratio": FORTUNE_SCENE_RATIO,
				"--ff-sky": art?.sky ?? "#7590a8",
				"--ff-sky-tex": art ? `url("${fortuneSkySrc(mapId)}")` : "none",
			})}
		>
			<div aria-hidden="true" className="ff-land">
				<span className="ff-sky" />
				<span className="ff-ground" />
			</div>
			<div className="ff-plate">
				{art?.decor.map((decor) => (
					<span
						aria-hidden="true"
						className="ff-decor"
						key={decor.id}
						style={cssVars({
							"--ratio": decor.ratio,
							"--w": decor.w,
							"--x": decor.x,
							"--y": decor.y,
							"--z": Math.round(decor.y),
						})}
					>
						<span className="ff-mark-shadow" />
						<FortunePic
							height={Math.round(PIC_W * decor.ratio)}
							src={fortunePieceSrc(mapId, decor.id, "built")}
							width={PIC_W}
						/>
					</span>
				))}
				<ul className="ff-marks">
					{marks.map((mark) => {
						const piece = art?.pieces[mark.id];
						if (!piece) {
							return null;
						}
						const name =
							map?.landmarks.find((l) => l.id === mark.id)?.name ?? mark.id;
						return (
							<Mark
								eager={eager}
								fx={fx?.landmarkId === mark.id ? fx : null}
								key={mark.id}
								mapId={mapId}
								mark={mark}
								piece={piece}
								pin={pin?.(mark, name) ?? null}
								place={piece}
							/>
						);
					})}
				</ul>
				{children}
			</div>
		</div>
	);
}

/** Stage pips of a landmark: gold built, red when it is damaged. */
export function FortunePips({ mark }: { mark: FortuneBoardMark }) {
	return (
		<span
			aria-hidden="true"
			className="ff-pips"
			data-damaged={mark.damaged ? "" : undefined}
		>
			{Array.from({ length: mark.maxStage }, (_, i) => i + 1).map((step) => (
				<i data-on={step <= mark.stage ? "" : undefined} key={step} />
			))}
		</span>
	);
}
