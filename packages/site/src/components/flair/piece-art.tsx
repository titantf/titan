"use client";

import type {
	FlairPiece,
	FramePiece,
	NameplatePiece,
} from "@hype/contracts/flair-piece";
import type { ThemeEffect } from "@hype/contracts/theme-scenery";
import { cn } from "@hype/ui/lib/utils";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { useOnScreen } from "@/hooks/use-on-screen";

import { Laurel } from "./laurel";
import { SceneEffects } from "./made-scene";
import {
	blend,
	CENTER,
	type FrameLine,
	frameLines,
	glowOf,
	laurelLeaf,
	paintId,
	pieceSrc,
} from "./piece-model";

/*
 * The nameplates and avatar frames players design (#1630), drawn from the
 * design in their id. A chunk of its own (art.tsx): most players wear none.
 * Styles: flair-piece.css. Motion is transform and opacity only; it
 * rests for reduced motion, in the lite look and while it is off screen, and a
 * nameplate in a list until its row is hovered.
 */

const HIDDEN = { "aria-hidden": true, "data-flair-art": "" } as const;

/** Rests a moving piece while nobody can see it. */
function useMotion<T extends Element>(moves: boolean) {
	const { onScreen, ref } = useOnScreen<T>(moves);
	return { ref, still: moves && !onScreen ? "" : undefined };
}

function Line({ grow, line }: { grow: number; line: FrameLine }) {
	const drawn = {
		strokeDasharray: line.dash,
		strokeLinecap: line.round ? ("round" as const) : undefined,
		strokeLinejoin: "round" as const,
		strokeWidth: line.width + grow,
	};
	return line.points ? (
		<polygon points={line.points} {...drawn} />
	) : (
		<circle
			cx={CENTER}
			cy={CENTER}
			pathLength={line.parts}
			r={line.r}
			{...drawn}
		/>
	);
}

/** The frame's shape in one paint; `grow` makes it wider, for its glow. */
function Shape({
	grow = 0,
	paint,
	piece,
}: {
	grow?: number;
	paint: string;
	piece: FramePiece;
}) {
	if (piece.shape === "laurel") {
		const { leaf, thick } = laurelLeaf(piece.width);
		return (
			<Laurel leaf={leaf + grow / 2} paint={paint} thick={thick + grow / 2} />
		);
	}
	return (
		<g fill="none" stroke={paint}>
			{frameLines(piece).map((line) => (
				<Line grow={grow} key={line.points ?? line.r} line={line} />
			))}
		</g>
	);
}

/** The player's own picture as a frame. */
function PictureFrame({
	glow,
	id,
	move,
	picture,
	tone,
}: {
	glow: number;
	id: string;
	move: FramePiece["move"];
	picture: NonNullable<FramePiece["picture"]>;
	tone: string | undefined;
}) {
	const { ref, still } = useMotion<HTMLSpanElement>(move !== "none");
	const over = `${(100 - picture.size) / 2}%`;
	return (
		<span
			{...HIDDEN}
			className={cn(
				"flair-frame flair-piece-frame flair-piece-frame--picture",
				move !== "none" && `flair-anim flair-piece-frame--${move}`
			)}
			data-flair-piece={id}
			data-still={still}
			ref={ref}
			style={
				{
					"--picture": `url("${pieceSrc(picture.upload)}")`,
					filter:
						glow > 0 ? `drop-shadow(0 0 ${glow * 2}px ${tone})` : undefined,
					height: `${picture.size}%`,
					left: over,
					top: over,
					width: `${picture.size}%`,
				} as CSSProperties
			}
		/>
	);
}

/** An avatar frame, drawn around the avatar. */
function PieceFrame({ id, piece }: { id: string; piece: FramePiece }) {
	const { colours, glow, move, picture } = piece;
	const { ref, still } = useMotion<SVGSVGElement>(!picture && move !== "none");
	if (picture) {
		return (
			<PictureFrame
				glow={glow}
				id={id}
				move={move}
				picture={picture}
				tone={colours[0]}
			/>
		);
	}
	const name = paintId(id);
	const [first] = colours;
	const paint =
		colours.length > 1 ? `url(#${name})` : (first ?? "currentColor");
	return (
		<svg
			{...HIDDEN}
			aria-hidden="true"
			className={cn(
				"flair-frame flair-size-own flair-piece-frame",
				move !== "none" && `flair-anim flair-piece-frame--${move}`
			)}
			data-flair-piece={id}
			data-still={still}
			focusable="false"
			ref={ref}
			viewBox="0 0 132 132"
		>
			<defs>
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id={name}
					x1="22"
					x2="110"
					y1="22"
					y2="110"
				>
					{colours.map((colour, i) => (
						<stop
							// biome-ignore lint/suspicious/noArrayIndexKey: the place of a colour in the blend is what it is
							key={i}
							offset={colours.length > 1 ? i / (colours.length - 1) : 0}
							stopColor={colour}
						/>
					))}
				</linearGradient>
				{move === "shine" ? (
					<mask id={`${name}-shape`}>
						<Shape paint="#fff" piece={piece} />
					</mask>
				) : null}
			</defs>
			{glowOf(glow).map(({ grow, opacity }) => (
				<g key={grow} opacity={opacity}>
					<Shape grow={grow} paint={paint} piece={piece} />
				</g>
			))}
			<Shape paint={paint} piece={piece} />
			{move === "shine" ? (
				<g mask={`url(#${name}-shape)`}>
					<path
						className="flair-part flair-piece-shine"
						d="M-34 0h22l-30 132h-22z"
						fill="#fff"
					/>
				</g>
			) : null}
		</svg>
	);
}

/**
 * One of the theme designer's effects (#1835), as small as in its tiles. A
 * list of players would run a canvas for each name: there it is one still
 * picture.
 */
function PlateEffect({ effect }: { effect: ThemeEffect }) {
	const box = useRef<HTMLElement>(null);
	const [plays, setPlays] = useState(false);
	useEffect(() => {
		setPlays(!box.current?.closest('[data-flair-context="list"]'));
	}, []);
	return (
		<i className="flair-piece-effect" ref={box}>
			<SceneEffects effects={[effect]} tile={plays ? "play" : true} />
		</i>
	);
}

/** The strip behind a name: it fills the name's box (`plateHost`). */
function PiecePlate({ id, piece }: { id: string; piece: NameplatePiece }) {
	const { angle, border, colours, motion, pattern, picture } = piece;
	const moves = motion !== "none";
	const { ref, still } = useMotion<HTMLSpanElement>(moves);
	return (
		<span
			{...HIDDEN}
			className={cn("flair-plate flair-piece-plate", moves && "flair-anim")}
			data-flair-piece={id}
			data-still={still}
			ref={ref}
			style={
				border
					? {
							border: `${border.width}px ${border.style} ${border.colour}`,
						}
					: undefined
			}
		>
			<span
				className="flair-piece-fill"
				style={{ backgroundImage: blend(angle, colours) }}
			>
				{picture ? (
					<i
						style={{
							background: `url("${pieceSrc(picture.upload)}") ${picture.x}% ${picture.y}% / cover no-repeat`,
							transform: `scale(${picture.zoom})`,
							transformOrigin: `${picture.x}% ${picture.y}%`,
						}}
					/>
				) : null}
				{pattern === "none" ? null : (
					<i className={`flair-piece-pattern--${pattern}`} />
				)}
				{typeof motion === "string" ? (
					moves && <i className={`flair-part flair-piece-motion--${motion}`} />
				) : (
					<PlateEffect effect={motion} />
				)}
			</span>
		</span>
	);
}

/** A nameplate or a frame from its design. */
export function PieceArt({ id, piece }: { id: string; piece: FlairPiece }) {
	switch (piece.kind) {
		case "frame":
			return <PieceFrame id={id} piece={piece} />;
		case "nameplate":
			return <PiecePlate id={id} piece={piece} />;
		default:
			return null;
	}
}
