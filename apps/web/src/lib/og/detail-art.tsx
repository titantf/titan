/**
 * The picture panel of the detail share card: a cover, an avatar, one item, a
 * grid of items or two players facing each other. Pictures are read and cut
 * here (images.ts); one that cannot be read leaves the Titan mark.
 */
import type { ReactNode } from "react";

import type { GuildFlag } from "@/components/guilds-hq/types";

import { Backdrop, type Drawable, oneLine, shadow } from "./card-parts";
import { QualityFill } from "./cards";
import {
	type DetailItem,
	ItemTile,
	itemArt,
	tilePictures,
} from "./detail-item";
import {
	GRID_MAX,
	itemGrid,
	LEAD_TILES,
	DETAIL_PANEL as WIDTH,
} from "./detail-layout";
import { Mark, PanelMark, Tag } from "./frame";
import { GuildFlagArt } from "./guild-flag";
import { picture, pictures } from "./images";
import { COLORS, OG_SIZE } from "./theme";

export type { DetailItem } from "./detail-item";

/** One player of a two-player card. */
export interface DetailSide {
	avatar: string | null;
	items?: DetailItem[];
	/** Null for a seat nobody took yet. */
	name: string | null;
	/** What this side put in ("12 items, 48 keys"). */
	note: string;
	won?: boolean;
}

export type DetailArt =
	| { kind: "none" }
	| { kind: "cover"; src: string | null }
	/** A picture of a page: shown whole, a cut would take its words. */
	| { kind: "shot"; src: string | null }
	| { caption?: string; kind: "avatar"; src: string | null }
	| {
			color?: string | null;
			effect?: string;
			kind: "item";
			src: string | null;
	  }
	| { flag: GuildFlag; kind: "flag" }
	| {
			caption?: string;
			items: DetailItem[];
			kind: "items";
			/** The first item large, the next three beside it. */
			lead?: boolean;
	  }
	| { kind: "versus"; sides: readonly [DetailSide, DetailSide] };

interface Panel {
	content?: ReactNode;
	panel: ReactNode;
}

const { height: HEIGHT } = OG_SIZE;
const GAP = 16;
/** Left edge of what sits on the panel, clear of its slant. */
const LEFT = 84;
const INNER = WIDTH - LEFT - 26;
const SHOT_HEIGHT = 470;
const SIDE_TOPS = [70, 340] as const;
const SIDE_AVATAR = 124;
const SIDE_ITEMS = 4;
const SIDE_TILE = 66;

const markPanel = (): Panel => ({
	content: <PanelMark height={280} top={175} width={WIDTH} />,
	panel: <Backdrop src={null} width={WIDTH} />,
});

async function coverPanel(src: string | null): Promise<Panel> {
	const cover = await picture(src, {
		fit: "cover",
		format: "jpeg",
		height: HEIGHT,
		maxUpscale: 3,
		width: WIDTH,
	});
	// Too small to fill the panel: shown whole, which enlarges it less.
	return cover
		? { panel: <Backdrop src={cover} width={WIDTH} /> }
		: shotPanel(src);
}

async function shotPanel(src: string | null): Promise<Panel> {
	const shot = await picture(src, {
		fit: "contain",
		format: "png",
		height: SHOT_HEIGHT,
		maxUpscale: 3,
		round: 14,
		width: INNER,
	});
	if (!shot) {
		return markPanel();
	}
	return {
		content: (
			// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
			<img
				alt=""
				height={SHOT_HEIGHT}
				src={shot}
				style={{
					left: LEFT,
					position: "absolute",
					top: (HEIGHT - SHOT_HEIGHT) / 2,
				}}
				width={INNER}
			/>
		),
		panel: <Backdrop src={null} width={WIDTH} />,
	};
}

async function avatarPanel(
	src: string | null,
	caption: string
): Promise<Panel> {
	const [front, backdrop] = await pictures(src, [
		{ fit: "cover", format: "jpeg", height: 260, width: 260 },
		{
			backdrop: true,
			fit: "cover",
			format: "jpeg",
			height: HEIGHT,
			width: WIDTH,
		},
	]);
	if (!front) {
		return markPanel();
	}
	return {
		content: (
			<div
				style={{
					alignItems: "center",
					display: "flex",
					flexDirection: "column",
					gap: 26,
					left: LEFT,
					position: "absolute",
					top: caption ? 145 : 185,
					width: INNER,
				}}
			>
				{/* biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image. */}
				<img
					alt=""
					height={260}
					src={front}
					style={{ borderRadius: 130, boxShadow: shadow }}
					width={260}
				/>
				{caption ? <Caption text={caption} /> : null}
			</div>
		),
		panel: <Backdrop src={backdrop ?? null} width={WIDTH} />,
	};
}

function Caption({ text }: { text: string }) {
	return (
		<div
			style={{
				...oneLine,
				color: "#ffffff",
				fontSize: 30,
				fontWeight: 700,
				maxWidth: INNER,
			}}
		>
			{text}
		</div>
	);
}

async function itemPanel(item: DetailItem): Promise<Panel> {
	const content = await itemArt(item);
	return content
		? { content, panel: <QualityFill color={item.color ?? COLORS.brand} /> }
		: markPanel();
}

async function itemsPanel(
	items: readonly DetailItem[],
	caption: string
): Promise<Panel> {
	const shown = items.slice(0, GRID_MAX);
	const [only] = shown;
	if (!only) {
		return markPanel();
	}
	if (shown.length === 1 && !caption) {
		return itemPanel(only);
	}
	const { columns, tile } = itemGrid(shown.length);
	const tiles = await tilePictures(shown, tile);
	const width = columns * tile + (columns - 1) * GAP;
	return {
		content: (
			<div
				style={{
					alignItems: "center",
					display: "flex",
					flexDirection: "column",
					gap: 22,
					height: HEIGHT,
					justifyContent: "center",
					left: LEFT,
					position: "absolute",
					top: 0,
					width: INNER,
				}}
			>
				<div style={{ display: "flex", flexWrap: "wrap", gap: GAP, width }}>
					{tiles.map(({ color, effect, key, src }) => (
						<ItemTile
							color={color}
							effect={effect}
							key={key}
							size={tile}
							src={src}
						/>
					))}
				</div>
				{caption ? <Caption text={caption} /> : null}
			</div>
		),
		panel: <DarkSlab />,
	};
}

/** The first item large and the next ones in a column beside it. */
async function leadPanel(items: readonly DetailItem[]): Promise<Panel> {
	const { beside, gap, large, small } = LEAD_TILES;
	const [first, rest] = await Promise.all([
		tilePictures(items.slice(0, 1), large),
		tilePictures(items.slice(1, beside + 1), small),
	]);
	return {
		content: (
			<div
				style={{
					alignItems: "center",
					display: "flex",
					gap,
					height: HEIGHT,
					justifyContent: "center",
					left: LEFT,
					position: "absolute",
					top: 0,
					width: INNER,
				}}
			>
				{first.map(({ color, effect, key, src }) => (
					<ItemTile
						color={color}
						effect={effect}
						key={key}
						size={large}
						src={src}
					/>
				))}
				<div
					style={{
						display: "flex",
						flexDirection: "column",
						gap,
						height: large,
					}}
				>
					{rest.map(({ color, effect, key, src }) => (
						<ItemTile
							color={color}
							effect={effect}
							key={key}
							size={small}
							src={src}
						/>
					))}
				</div>
			</div>
		),
		panel: <DarkSlab />,
	};
}

/** A dark panel, for pictures that bring their own colours. */
function DarkSlab() {
	return (
		<div
			style={{
				backgroundColor: "#111921",
				backgroundImage: "linear-gradient(170deg, #1d2a36, #0b1015)",
				display: "flex",
				height: HEIGHT,
				left: 0,
				position: "absolute",
				top: 0,
				width: WIDTH,
			}}
		/>
	);
}

async function sideView(
	side: DetailSide,
	top: number,
	text: Drawable
): Promise<ReactNode> {
	const items = (side.items ?? []).slice(0, SIDE_ITEMS);
	const [avatar, tiles] = await Promise.all([
		picture(side.avatar, {
			fit: "cover",
			format: "jpeg",
			height: SIDE_AVATAR,
			width: SIDE_AVATAR,
		}),
		tilePictures(items, SIDE_TILE),
	]);
	const name = side.name === null ? "Open seat" : text(side.name) || "Player";
	return (
		<div
			style={{
				display: "flex",
				gap: 22,
				left: LEFT,
				position: "absolute",
				top,
				width: INNER,
			}}
		>
			{avatar ? (
				// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
				<img
					alt=""
					height={SIDE_AVATAR}
					src={avatar}
					style={{ borderRadius: SIDE_AVATAR / 2 }}
					width={SIDE_AVATAR}
				/>
			) : (
				<div
					style={{
						alignItems: "center",
						backgroundColor: COLORS.brandInk,
						borderRadius: SIDE_AVATAR / 2,
						display: "flex",
						height: SIDE_AVATAR,
						justifyContent: "center",
						width: SIDE_AVATAR,
					}}
				>
					<Mark color={COLORS.brand} height={66} />
				</div>
			)}
			<div
				style={{
					color: COLORS.brandInk,
					display: "flex",
					flexDirection: "column",
					gap: 6,
					width: INNER - SIDE_AVATAR - 22,
				}}
			>
				{side.won ? (
					<div style={{ display: "flex" }}>
						<Tag
							background={COLORS.brandInk}
							color={COLORS.brand}
							font="display"
							letterSpacing={1.4}
							padding="6px 12px 5px"
							size={17}
						>
							Winner
						</Tag>
					</div>
				) : null}
				<div
					style={{
						...oneLine,
						fontSize: 34,
						fontWeight: 700,
						maxWidth: INNER - SIDE_AVATAR - 22,
					}}
				>
					{name}
				</div>
				<div style={{ display: "flex", fontSize: 24, fontWeight: 500 }}>
					{side.note}
				</div>
				{tiles.length > 0 ? (
					<div style={{ display: "flex", gap: 8, marginTop: 6 }}>
						{tiles.map(({ color, key, src }) => (
							<ItemTile color={color} key={key} size={SIDE_TILE} src={src} />
						))}
					</div>
				) : null}
			</div>
		</div>
	);
}

async function versusPanel(
	sides: readonly [DetailSide, DetailSide],
	text: Drawable
): Promise<Panel> {
	const [first, second] = await Promise.all([
		sideView(sides[0], SIDE_TOPS[0], text),
		sideView(sides[1], SIDE_TOPS[1], text),
	]);
	return {
		content: (
			<div
				style={{
					display: "flex",
					height: HEIGHT,
					left: 0,
					position: "absolute",
					top: 0,
					width: WIDTH,
				}}
			>
				{first}
				{second}
			</div>
		),
		panel: <Backdrop src={null} width={WIDTH} />,
	};
}

/** The panel fill and what sits on it, with every picture read. */
export function panelOf(art: DetailArt, text: Drawable): Promise<Panel> {
	switch (art.kind) {
		case "cover":
			return coverPanel(art.src);
		case "shot":
			return shotPanel(art.src);
		case "avatar":
			return avatarPanel(art.src, text(art.caption ?? ""));
		case "flag":
			return Promise.resolve({
				content: <GuildFlagArt flag={art.flag} width={WIDTH} />,
				panel: <QualityFill color={art.flag.color} />,
			});
		case "item":
			return itemPanel(art);
		case "items":
			return art.lead && art.items.length > 1
				? leadPanel(art.items)
				: itemsPanel(art.items, text(art.caption ?? ""));
		case "versus":
			return versusPanel(art.sides, text);
		default:
			return Promise.resolve(markPanel());
	}
}
