/**
 * The item pictures of the detail share card (detail-art.tsx): one large, or
 * a tile of a grid, each with the still of its Unusual effect behind it.
 */
import type { ReactNode } from "react";

import { DETAIL_PANEL } from "./detail-layout";
import { Mark } from "./frame";
import { picture } from "./images";
import { qualityFill } from "./layout";
import { OG_SIZE } from "./theme";

/** An item picture on its quality colour ("rgb(...)" or "#rrggbb"). */
export interface DetailItem {
	color?: string | null;
	/** The still of its Unusual effect, drawn behind it. */
	effect?: string;
	src: string | null;
	/** The picture has a wide empty edge (a small plant): cut it off. */
	trim?: boolean;
}

const TILE = "#1c2023";
/** How wide the effect behind a single item is. */
const ITEM_EFFECT = 500;

/** The still of an effect, 224 by 128 pixels, `width` wide. */
const effectPicture = (src: string | undefined, width: number) =>
	picture(src, {
		fade: true,
		fit: "contain",
		format: "png",
		height: effectHeight(width),
		width,
	});

const effectHeight = (width: number): number => Math.round((width * 128) / 224);

/** The picture of a single item with its effect; null when it cannot be read. */
export async function itemArt({
	effect,
	src,
	trim,
}: DetailItem): Promise<ReactNode> {
	const [art, glow] = await Promise.all([
		picture(src, {
			fit: "contain",
			format: "png",
			height: 420,
			trim,
			width: 420,
		}),
		effectPicture(effect, ITEM_EFFECT),
	]);
	if (!art) {
		return null;
	}
	return (
		<div
			style={{
				display: "flex",
				height: OG_SIZE.height,
				left: 0,
				position: "absolute",
				top: 0,
				width: DETAIL_PANEL,
			}}
		>
			{glow ? (
				// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
				<img
					alt=""
					height={effectHeight(ITEM_EFFECT)}
					src={glow}
					style={{
						left: 310 - ITEM_EFFECT / 2,
						position: "absolute",
						top: 40,
					}}
					width={ITEM_EFFECT}
				/>
			) : null}
			{/* biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image. */}
			<img
				alt=""
				height={420}
				src={art}
				style={{ left: 100, position: "absolute", top: 96 }}
				width={420}
			/>
		</div>
	);
}

/** One item picture on its colour, `size` wide. */
export function ItemTile({
	color,
	effect = null,
	size,
	src,
}: {
	color: string | null;
	effect?: string | null;
	size: number;
	src: string | null;
}) {
	const fill = color ? qualityFill(color) : null;
	const inner = Math.round(size * 0.82);
	return (
		<div
			style={{
				alignItems: "center",
				backgroundColor: fill?.mid ?? TILE,
				...(fill
					? {
							backgroundImage: `linear-gradient(160deg, ${fill.mid}, ${fill.edge})`,
						}
					: {}),
				borderRadius: Math.round(size * 0.11),
				display: "flex",
				height: size,
				justifyContent: "center",
				position: "relative",
				width: size,
			}}
		>
			{effect ? (
				// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
				<img
					alt=""
					height={effectHeight(size)}
					src={effect}
					style={{ left: 0, position: "absolute", top: 2 }}
					width={size}
				/>
			) : null}
			{src ? (
				// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
				<img alt="" height={inner} src={src} width={inner} />
			) : (
				<Mark color="#ffffff" height={Math.round(size * 0.5)} />
			)}
		</div>
	);
}

/** The pictures of `items` for tiles `size` wide. */
export const tilePictures = (items: readonly DetailItem[], size: number) => {
	const inner = Math.round(size * 0.82);
	return Promise.all(
		items.map(async (item, i) => ({
			color: item.color ?? null,
			effect: await effectPicture(item.effect, size),
			key: `${i}`,
			src: await picture(item.src, {
				fit: "contain",
				format: "png",
				height: inner,
				trim: item.trim,
				width: inner,
			}),
		}))
	);
};
