import type { TitleGradient } from "@hype/contracts/title-gradient-spec";
import { type CSSProperties, type ReactNode, useId } from "react";

/**
 * One grey paint layer of a drawn prop (generated-art.tsx) painted with a
 * moving gradient instead of one colour (#1357): the layer itself, then a
 * tiled strip of the gradient's colours multiplied over it, cut to the
 * layer's shape. Same multiply as the one colour filter, so the prop keeps
 * its shading.
 *
 * Like a gradient title (titles.css): a sweep's tile is twice the frame, so
 * the colours flow across the prop; a pulse's tile is fifty frames, so the
 * prop shows one colour at a time, fading through them.
 */
const FRAME = 128;
const SWEEP_TILE = FRAME * 2;
const PULSE_TILE = FRAME * 50;

/** `children` (a filled rect) multiplied over the grey layer, in its shape. */
function PaintedLayer({
	children,
	href,
	id,
}: {
	children: ReactNode;
	href: string;
	id: string;
}) {
	return (
		<>
			<mask
				height={FRAME}
				id={`${id}m`}
				maskUnits="userSpaceOnUse"
				style={{ maskType: "alpha" }}
				width={FRAME}
				x="0"
				y="0"
			>
				<image height={FRAME} href={href} width={FRAME} />
			</mask>
			<image height={FRAME} href={href} width={FRAME} />
			<g mask={`url(#${id}m)`} style={{ mixBlendMode: "multiply" }}>
				{children}
			</g>
		</>
	);
}

/** The blank face of the name tag, where a fade runs from end to end. */
const FADE = { from: 44, to: 114 };

/**
 * A paint layer in several colours that stand still: a name tag whose words
 * change colour (#1534), its colours in reading order from left to right.
 */
export function FadeLayer({
	colours,
	href,
}: {
	/** Two or more "#rrggbb". */
	colours: string[];
	href: string;
}) {
	const id = useId();
	return (
		<>
			<defs>
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id={`${id}g`}
					x1={FADE.from}
					x2={FADE.to}
					y1="0"
					y2="0"
				>
					{colours.map((colour, index) => (
						<stop
							key={colour}
							offset={index / Math.max(1, colours.length - 1)}
							stopColor={colour}
						/>
					))}
				</linearGradient>
			</defs>
			<PaintedLayer href={href} id={id}>
				<rect fill={`url(#${id}g)`} height={FRAME} width={FRAME} x="0" y="0" />
			</PaintedLayer>
		</>
	);
}

export function FlowLayer({
	href,
	gradient,
	phase = 0,
}: {
	/** The grey layer picture. */
	href: string;
	gradient: TitleGradient;
	/** 0..1 of a loop, so two layers of one prop do not match. */
	phase?: number;
}) {
	const id = useId();
	const tile = gradient.mode === "pulse" ? PULSE_TILE : SWEEP_TILE;
	const stops = [...gradient.stops, gradient.stops[0]];
	const strip: CSSProperties & Record<`--${string}`, string> = {
		"--paint-loop": `${tile}px`,
		"--title-gradient-period": `${gradient.period}s`,
		animationDelay: `${-phase * gradient.period}s`,
	};
	return (
		<>
			<defs>
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id={`${id}g`}
					spreadMethod="repeat"
					x1="0"
					x2={tile}
					y1="0"
					y2="0"
				>
					{stops.map((stop, index) => (
						<stop
							// biome-ignore lint/suspicious/noArrayIndexKey: a stop's place is its identity; colours repeat.
							key={index}
							offset={index / (stops.length - 1)}
							stopColor={`#${stop}`}
						/>
					))}
				</linearGradient>
			</defs>
			<PaintedLayer href={href} id={id}>
				<rect
					className="paint-flow-strip flair-anim"
					fill={`url(#${id}g)`}
					height={FRAME}
					style={strip}
					width={tile + FRAME}
					x={-tile}
					y="0"
				/>
			</PaintedLayer>
		</>
	);
}
