import {
	channels,
	type DrawableItem,
	type GeneratedArtKind,
	ITEM_PROPS,
	inkOn,
	itemArtColour,
	itemPaintwork,
	RECORD_LABEL,
	songInitials,
	TAG_FACE,
	tagWords,
} from "@hype/contracts/item-art";
import { qualityColor } from "@hype/contracts/items";
import { type ReactNode, useId } from "react";
import {
	Defs,
	FeColorMatrix,
	Filter,
	G,
	Image,
	LinearGradient,
	Mask,
	Rect,
	Stop,
	Svg,
	Text,
} from "react-native-svg";

import { TagArt } from "@/components/tag-art";
import { siteUrl } from "@/lib/api";

// The pictures the website draws from an item's own data (#2245): a name tag
// with its words, a dye in its colour, a song with its initials. The colours,
// the words and their places come from @hype/contracts/item-art, so the app
// and the website draw the same thing. Paints that move on the website stand
// still here. A name tag in one colour is two plain pictures (tag-art.tsx).

const SIZE = 128;
/** The painted part of the tag, left to right (web paint-flow-layer.tsx). */
const FADE = { x1: 44, x2: 114 } as const;
/** Svg ids are read as `url(#id)`: only plain letters and digits are safe. */
const NOT_ID = /[^a-zA-Z0-9]/g;
/** Not in the native types; the web build needs it for the right colours. */
const SRGB = { colorInterpolationFilters: "sRGB" } as object;

const layerUrl = (prop: string, layer?: "a" | "b") =>
	siteUrl(`/art/drawn/${prop}${layer ? `-${layer}` : ""}.webp`);

/** Multiplies a grey paint layer by one colour. */
function Tint({ colour, id }: { colour: string; id: string }) {
	const [r, g, b] = channels(colour);
	return (
		<Filter height="1" id={id} width="1" x="0" y="0" {...SRGB}>
			<FeColorMatrix
				type="matrix"
				values={`${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`}
			/>
		</Filter>
	);
}

function PaintLayer({
	colour,
	href,
	id,
}: {
	colour: string;
	href: string;
	id: string;
}) {
	return (
		<>
			<Defs>
				<Tint colour={colour} id={id} />
			</Defs>
			<Image filter={`url(#${id})`} height={SIZE} href={href} width={SIZE} />
		</>
	);
}

/**
 * A grey paint layer multiplied by colours that run from left to right: its
 * outline in black, and over it the colours, as strong as the grey is light.
 */
function FadeLayer({
	colours,
	href,
	id,
}: {
	colours: string[];
	href: string;
	id: string;
}) {
	const stops = colours.map((colour, index) => ({
		colour,
		offset: index / (colours.length - 1),
	}));
	return (
		<>
			<PaintLayer colour="#000000" href={href} id={`${id}k`} />
			<Defs>
				<LinearGradient
					gradientUnits="userSpaceOnUse"
					id={`${id}g`}
					x1={FADE.x1}
					x2={FADE.x2}
					y1={0}
					y2={0}
				>
					{stops.map(({ colour, offset }) => (
						<Stop key={offset} offset={offset} stopColor={colour} />
					))}
				</LinearGradient>
				<Mask
					height={SIZE}
					id={`${id}m`}
					maskUnits="userSpaceOnUse"
					width={SIZE}
					x={0}
					y={0}
				>
					<Image height={SIZE} href={href} width={SIZE} />
				</Mask>
			</Defs>
			<Rect
				fill={`url(#${id}g)`}
				height={SIZE}
				mask={`url(#${id}m)`}
				width={SIZE}
			/>
		</>
	);
}

function Words({
	children,
	fill,
	size,
	x,
	y,
}: {
	children: ReactNode;
	fill: string;
	size: number;
	x: number;
	y: number;
}) {
	return (
		<Text
			fill={fill}
			fontSize={size}
			fontWeight="800"
			opacity={0.92}
			textAnchor="middle"
			x={x}
			y={y}
		>
			{children}
		</Text>
	);
}

/** The picture of an item the website draws itself; `kind` from `itemArtKind`. */
export function DrawnItemArt({
	item,
	kind,
	size,
}: {
	item: DrawableItem & { quality?: string | null };
	kind: GeneratedArtKind;
	size: number;
}) {
	const id = `art${useId().replace(NOT_ID, "")}`;
	const prop = ITEM_PROPS[kind];
	const { fade, fill, gradient, second } = itemPaintwork({
		color: itemArtColour(item, kind),
		kind,
		name: item.name,
		qualityColor: qualityColor(item.quality),
	});
	const colours = gradient ? gradient.stops.map((stop) => `#${stop}`) : fade;
	const fades = colours !== undefined && colours.length > 1;
	if (kind === "tag" && !fades) {
		return <TagArt fill={fill} name={item.name} size={size} />;
	}
	const words = kind === "tag" ? tagWords(item.name) : null;
	return (
		<Svg height={size} viewBox={`0 0 ${SIZE} ${SIZE}`} width={size}>
			<Image height={SIZE} href={layerUrl(prop)} width={SIZE} />
			{fades ? (
				<FadeLayer colours={colours} href={layerUrl(prop, "a")} id={id} />
			) : (
				<PaintLayer colour={fill} href={layerUrl(prop, "a")} id={`${id}a`} />
			)}
			{second ? (
				<PaintLayer colour={second} href={layerUrl(prop, "b")} id={`${id}b`} />
			) : null}
			{words ? (
				<G transform={`rotate(${TAG_FACE.angle} ${TAG_FACE.x} ${TAG_FACE.y})`}>
					{words.lines.map(({ text, y }) => (
						<Words
							fill={inkOn(...(fade ?? [fill]))}
							key={y}
							size={words.size}
							x={TAG_FACE.x}
							y={y}
						>
							{text}
						</Words>
					))}
				</G>
			) : null}
			{kind === "music" ? (
				<Words
					fill={inkOn(fill)}
					size={RECORD_LABEL.size}
					x={RECORD_LABEL.x}
					y={RECORD_LABEL.y}
				>
					{songInitials(item.name)}
				</Words>
			) : null}
		</Svg>
	);
}
