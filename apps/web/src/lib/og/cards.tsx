/**
 * The item, forum thread and server share cards (Designer 2 mockups,
 * Shared/seo-1214/og), drawn from models.ts with their pictures already read
 * and cut in sharp (images.ts). All three sit in one frame (frame.tsx): text
 * left, picture panel right. The profile's share picture is the player's
 * Titan 3 ID card (#967, u/[steamId]/opengraph-image.tsx).
 * `text` keeps only what the card fonts can draw; a name left empty by it is
 * not drawn (the page title still carries it).
 */
import {
	body,
	type Drawable,
	display,
	Heading,
	muted,
	oneLine,
} from "./card-parts";
import { Frame, Mark, Tag } from "./frame";
import { isLight, itemNameStep, qualityFill } from "./layout";
import type { ItemCardModel } from "./models";
import { COLORS, OG_SIZE } from "./theme";

export type { Drawable, PanelPictures } from "./card-parts";
export { ServerCard } from "./server-card";
export { ThreadCard } from "./thread-card";

const ITEM_PANEL = 560;

/** The item panel: a radial in the quality colour and a soft floor shadow. */
export function QualityFill({ color }: { color: string }) {
	const { edge, mid, middle } = qualityFill(color);
	const { height } = OG_SIZE;
	return (
		<svg
			aria-hidden="true"
			height={height}
			style={{ left: 0, position: "absolute", top: 0 }}
			viewBox={`0 0 ${ITEM_PANEL} ${height}`}
			width={ITEM_PANEL}
			xmlns="http://www.w3.org/2000/svg"
		>
			<defs>
				<radialGradient
					cx={ITEM_PANEL * 0.56}
					cy={height * 0.46}
					gradientTransform={`translate(0 ${height * 0.46}) scale(1 ${(0.62 * height) / (0.7 * ITEM_PANEL)}) translate(0 ${-height * 0.46})`}
					gradientUnits="userSpaceOnUse"
					id="fill"
					r={ITEM_PANEL * 0.7}
				>
					<stop offset="0%" stopColor={middle} />
					<stop offset="46%" stopColor={mid} />
					<stop offset="100%" stopColor={edge} />
				</radialGradient>
				<radialGradient id="floor">
					<stop offset="0%" stopColor="rgb(20, 0, 30)" stopOpacity="0.55" />
					<stop offset="100%" stopColor="rgb(20, 0, 30)" stopOpacity="0" />
				</radialGradient>
			</defs>
			<rect fill="url(#fill)" height={height} width={ITEM_PANEL} x="0" y="0" />
			<ellipse cx={310} cy={480} fill="url(#floor)" rx={180} ry={28} />
		</svg>
	);
}

export function ItemCard({
	art,
	model,
	text,
}: {
	art: string | null;
	model: ItemCardModel;
	text: Drawable;
}) {
	const name = text(model.name);
	const quality = text(model.quality);
	const type = text(model.type);
	// The tag in the hex form of the quality colour (satori reads no "rgb(r g b)").
	const tagColor = qualityFill(model.qualityColor).mid;
	return (
		<Frame
			kind="Item"
			panel={<QualityFill color={model.qualityColor} />}
			panelContent={
				art ? (
					// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
					<img
						alt=""
						height={420}
						src={art}
						style={{ left: 100, position: "absolute", top: 96 }}
						width={420}
					/>
				) : (
					<div
						style={{
							display: "flex",
							justifyContent: "center",
							left: 100,
							position: "absolute",
							top: 156,
							width: 420,
						}}
					>
						<Mark color={COLORS.brandInk} height={300} />
					</div>
				)
			}
			panelWidth={ITEM_PANEL}
		>
			<div style={body(196, 590)}>
				<div
					style={{
						alignItems: "center",
						display: "flex",
						fontSize: 22,
						fontWeight: 700,
						gap: 16,
						letterSpacing: 22 * 0.09,
						textTransform: "uppercase",
					}}
				>
					{quality ? (
						<Tag
							background={tagColor}
							color={isLight(tagColor) ? COLORS.brandInk : "#ffffff"}
							font="text"
							letterSpacing={22 * 0.09}
							padding="6px 14px 5px"
							size={22}
						>
							{quality}
						</Tag>
					) : null}
					{type ? (
						<div style={{ ...oneLine, color: COLORS.mutedForeground }}>
							{type}
						</div>
					) : null}
				</div>
				{name ? (
					<div style={{ display: "flex", marginTop: 22 }}>
						<Heading
							lineHeight={1.05}
							step={itemNameStep(name)}
							text={name}
							width={590}
						/>
					</div>
				) : null}
				<div
					style={{
						alignItems: "baseline",
						display: "flex",
						gap: 20,
						marginTop: 40,
					}}
				>
					<div
						style={{
							...display(54, 1),
							color: COLORS.foreground,
							display: "flex",
						}}
					>
						{model.serial}
					</div>
					<div style={muted(28)}>{model.owners}</div>
				</div>
			</div>
		</Frame>
	);
}
