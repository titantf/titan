/**
 * The section card (#435): the section's title and one line about it on the
 * left, its picture from the site's own art in the panel (lib/og/sections.ts).
 * A `stage` section (#1786) has its real interface behind the words instead.
 * Pictures and text are compiled into the build, so there is no API read.
 */
import { Backdrop, body, type Drawable, Heading, shadow } from "./card-parts";
import { Frame, PanelMark, StageFrame } from "./frame";
import { picture, pictures } from "./images";
import { sectionTitleStep } from "./layout";
import { type SectionCard, sectionCard } from "./sections";
import { clampText } from "./text";
import { COLORS, OG_SIZE } from "./theme";

const SECTION_PANEL = 560;
const TEXT_WIDTH = 540;
/** A picture shown whole: its box, and its left edge clear of the slant. */
const WHOLE = { height: 277, left: 88, width: 440 } as const;
/** The words beside a stage's window. */
const STAGE_TEXT_WIDTH = 500;

export interface SectionCardModel extends SectionCard {
	key: string;
}

/** The card of the section at `key` ("shop", "arcade/giveaways"), or null when there is none. */
export function loadSection(
	key: string[] | undefined
): Promise<SectionCardModel | null> {
	const joined = (key ?? []).map(decodeURIComponent).join("/");
	const card = sectionCard(joined);
	return Promise.resolve(card ? { ...card, key: joined } : null);
}

function Words({
	color,
	model,
	text,
	width,
}: {
	/** Colour of the line under the title. */
	color: string;
	model: SectionCardModel;
	text: Drawable;
	width: number;
}) {
	const title = text(model.title);
	const line = text(clampText(model.line, 150));
	return (
		<div style={body(176, width)}>
			{title ? (
				<Heading
					lineHeight={1.06}
					step={sectionTitleStep(title, width)}
					text={title}
					width={width}
				/>
			) : null}
			{line ? (
				<div
					style={{
						color,
						display: "block",
						fontSize: 28,
						fontWeight: 500,
						lineClamp: 4,
						lineHeight: 1.35,
						marginTop: title ? 26 : 0,
						overflow: "hidden",
						width: width - 20,
					}}
				>
					{line}
				</div>
			) : null}
		</div>
	);
}

/** On the panel: the whole picture, or the Titan mark when there is none. */
function PanelContent({
	cover,
	front,
}: {
	cover: string | null;
	front: string | null;
}) {
	if (front) {
		return (
			// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
			<img
				alt=""
				height={WHOLE.height}
				src={front}
				style={{
					borderRadius: 18,
					boxShadow: shadow,
					left: WHOLE.left,
					position: "absolute",
					top: Math.round((OG_SIZE.height - WHOLE.height) / 2),
				}}
				width={WHOLE.width}
			/>
		);
	}
	return cover ? null : (
		<PanelMark height={260} top={185} width={SECTION_PANEL} />
	);
}

export function SectionCardView({
	cover,
	front = null,
	model,
	text,
}: {
	cover: string | null;
	/** The whole picture over its own blur, for a `whole` section. */
	front?: string | null;
	model: SectionCardModel;
	text: Drawable;
}) {
	if (model.stage) {
		return (
			<StageFrame kind={model.kind} src={cover}>
				<Words
					color={COLORS.foreground}
					model={model}
					text={text}
					width={STAGE_TEXT_WIDTH}
				/>
			</StageFrame>
		);
	}
	return (
		<Frame
			kind={model.kind}
			panel={<Backdrop src={cover} width={SECTION_PANEL} />}
			panelContent={<PanelContent cover={cover} front={front} />}
			panelWidth={SECTION_PANEL}
		>
			<Words
				color={COLORS.mutedForeground}
				model={model}
				text={text}
				width={TEXT_WIDTH}
			/>
		</Frame>
	);
}

/** Section pictures fill a 560 x 630 panel, cut from the middle. */
const COVER = {
	fit: "cover",
	format: "jpeg",
	height: OG_SIZE.height,
	width: SECTION_PANEL,
} as const;

const FRONT = { height: WHOLE.height, width: WHOLE.width } as const;

/** A stage fills the card; as a PNG, so its small text is not squeezed twice. */
const STAGE = { ...OG_SIZE, fit: "cover", format: "png" } as const;

/** Drawer for cardImage (render.tsx). */
export async function drawSection(model: SectionCardModel, text: Drawable) {
	if (model.whole) {
		const [front = null, cover = null] = await pictures(model.picture, [
			{ fit: "contain", format: "png", ...FRONT },
			{ ...COVER, backdrop: true },
		]);
		return (
			<SectionCardView cover={cover} front={front} model={model} text={text} />
		);
	}
	return (
		<SectionCardView
			cover={await picture(model.picture, model.stage ? STAGE : COVER)}
			model={model}
			text={text}
		/>
	);
}
