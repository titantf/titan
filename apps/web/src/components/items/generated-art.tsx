import {
	channels,
	type GeneratedArtKind,
	ITEM_PROPS,
	inkOn,
	itemPaintwork,
	RECORD_LABEL,
	songInitials,
	TAG_FACE,
	tagWords,
} from "@hype/contracts/item-art";
import type { TitleGradient } from "@hype/contracts/title-gradient-spec";
import { type ReactNode, useId } from "react";

import { EarlyPicture } from "@/components/site/early-picture";
import { HeartText } from "@/components/social/heart-text";

import { FadeLayer, FlowLayer } from "./paint-flow-layer";

/**
 * Item art built from the item's own data, for the item types that share one
 * generic picture on the old site: thousands of name tags (titles), name and
 * chat dyes, battle calls, death and medic cries, REM songs and dispenser
 * themes. One picture per item would cost an image model run each, so these
 * work the way TF2's own paint cans do: one rendered prop per type
 * (public/art/drawn), with its paintable part kept as a separate grey layer
 * that is tinted here with the item's colour. Titles also get their words on
 * the tag, and songs their initials on the record label.
 *
 * The props are rendered in TF2's backpack icon style: soft lit, matte, no
 * outlines. Colours come from the item (`color`: one hex, or two for a name
 * dye, from the legacy `item_function`), else from its quality, else from a
 * stable hash of its name so the same item always looks the same. A name
 * tag painted with a gradient (#1357) gets the gradient flowing over its
 * paint layer instead, and one whose words change colour (#1534) shows those
 * colours side by side (paint-flow-layer.tsx).
 *
 * Which items are drawn, their colours and their words are in
 * @hype/contracts/item-art: the phone app draws the same pictures (#2245).
 */
const ART = "/art/drawn";

type PaintLayer = "a" | "b";

/** A paint layer's moving gradient, and how far into its loop it starts. */
export interface LayerFlow {
	gradient: TitleGradient;
	phase?: number;
}

/**
 * One rendered prop: its picture, then each grey paint layer multiplied by a
 * colour. Layer "a" is the prop's main paint, "b" the second one (the second
 * can of a name dye). A layer in `flows` takes a moving gradient instead, the
 * main paint takes `fade` (two or more colours) as a still one.
 */
export function Prop({
	fade,
	name,
	paints,
	flows = {},
}: {
	fade?: string[];
	name: string;
	paints: Partial<Record<PaintLayer, string>>;
	flows?: Partial<Record<PaintLayer, LayerFlow>>;
}) {
	const id = useId();
	const layers = (["a", "b"] as const).flatMap((layer) => {
		const paint = paints[layer];
		return paint && !flows[layer] && !(fade && layer === "a")
			? [{ layer, paint }]
			: [];
	});
	const flowing = (["a", "b"] as const).flatMap((layer) => {
		const flow = flows[layer];
		return flow ? [{ flow, layer }] : [];
	});
	return (
		<>
			<defs>
				{layers.map(({ layer, paint }) => {
					const [r, g, b] = channels(paint);
					return (
						<filter
							colorInterpolationFilters="sRGB"
							height="1"
							id={`${id}${layer}`}
							key={layer}
							width="1"
							x="0"
							y="0"
						>
							<feColorMatrix
								type="matrix"
								values={`${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`}
							/>
						</filter>
					);
				})}
			</defs>
			<image height="128" href={`${ART}/${name}.webp`} width="128" />
			{layers.map(({ layer }) => (
				<image
					filter={`url(#${id}${layer})`}
					height="128"
					href={`${ART}/${name}-${layer}.webp`}
					key={layer}
					width="128"
				/>
			))}
			{fade ? (
				<FadeLayer colours={fade} href={`${ART}/${name}-a.webp`} />
			) : null}
			{flowing.map(({ layer, flow }) => (
				<FlowLayer
					gradient={flow.gradient}
					href={`${ART}/${name}-${layer}.webp`}
					key={layer}
					phase={flow.phase}
				/>
			))}
		</>
	);
}

export function Frame({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<svg
			aria-label={label}
			className="size-full select-none"
			role="img"
			viewBox="0 0 128 128"
			xmlns="http://www.w3.org/2000/svg"
		>
			{children}
		</svg>
	);
}

function Tag({
	fade,
	name,
	fill,
	gradient,
}: {
	/** The colours of a tag whose words change colour (#1534). */
	fade?: string[];
	name: string;
	fill: string;
	/** A gradient paint (#1357): it flows over the tag, `fill` its first stop. */
	gradient?: TitleGradient | null;
}) {
	const { lines, size } = tagWords(name);
	return (
		<>
			<Prop
				fade={fade}
				flows={gradient ? { a: { gradient } } : undefined}
				name="tag"
				paints={{ a: fill }}
			/>
			{/* The title, printed on the tag and following its tilt. */}
			<text
				fill={inkOn(...(fade ?? [fill]))}
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize={size}
				fontStretch="88%"
				fontWeight="800"
				opacity="0.92"
				textAnchor="middle"
				transform={`rotate(${TAG_FACE.angle} ${TAG_FACE.x} ${TAG_FACE.y})`}
				x={TAG_FACE.x}
			>
				{lines.map(({ text, y }) => (
					<tspan key={y} x={TAG_FACE.x} y={y}>
						<HeartText as="tspan">{text}</HeartText>
					</tspan>
				))}
			</text>
		</>
	);
}

function Music({ name, fill }: { name: string; fill: string }) {
	return (
		<>
			<Prop name="record" paints={{ a: fill }} />
			{/* The song's initials, above the spindle hole. */}
			<text
				fill={inkOn(fill)}
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize={RECORD_LABEL.size}
				fontStretch="88%"
				fontWeight="800"
				opacity="0.92"
				textAnchor="middle"
				x={RECORD_LABEL.x}
				y={RECORD_LABEL.y}
			>
				{songInitials(name)}
			</text>
		</>
	);
}

/**
 * Above the fold: a drawing names its pictures inside an <svg>, where the
 * browser finds them only once it lays the page out. This asks for them with
 * the HTML (#1459).
 */
export function EarlyDrawnArt({ kind }: { kind: GeneratedArtKind }) {
	const prop = ITEM_PROPS[kind];
	return [prop, `${prop}-a`, ...(kind === "name-dye" ? [`${prop}-b`] : [])].map(
		(file) => <EarlyPicture key={file} src={`${ART}/${file}.webp`} />
	);
}

export function GeneratedItemArt({
	kind,
	name,
	color,
	qualityColor,
}: {
	kind: GeneratedArtKind;
	name: string;
	/**
	 * One hex, or two comma separated for a name dye (legacy item_function).
	 * A tag also takes a gradient spec (a painted name tag or title, #1357),
	 * or every colour of its words, comma separated (`tagPaint`, #1534).
	 */
	color?: string | null;
	/** The item's quality colour, used when it carries no colour of its own. */
	qualityColor?: string | null;
}) {
	const { fade, fill, gradient, second } = itemPaintwork({
		color,
		kind,
		name,
		qualityColor,
	});
	if (kind === "tag") {
		return (
			<Frame label={name}>
				<Tag fade={fade} fill={fill} gradient={gradient} name={name} />
			</Frame>
		);
	}
	if (kind === "music") {
		return (
			<Frame label={name}>
				<Music fill={fill} name={name} />
			</Frame>
		);
	}
	// A name dye is two cans, like TF2's team paints: one per colour.
	return (
		<Frame label={name}>
			<Prop name={ITEM_PROPS[kind]} paints={{ a: fill, b: second }} />
		</Frame>
	);
}
