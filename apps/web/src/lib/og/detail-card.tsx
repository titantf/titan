/**
 * The share card of a detail page (#435): the person behind it, its title,
 * a line of its own text and up to three figures left, its picture right.
 * A page's loader builds a DetailCardModel from what a signed-out visitor
 * may see; drawDetail draws it. Private, deleted and staff-only records
 * give null, which shares as the site.
 */
import {
	body,
	type Drawable,
	display,
	Heading,
	muted,
	oneLine,
} from "./card-parts";
import { type DetailArt, panelOf } from "./detail-art";
import {
	DETAIL_PANEL,
	DETAIL_TEXT,
	detailTitleStep,
	LINE,
	PERSON_ROOM,
	QUOTE,
	TITLE_GAP,
	TITLE_LINE,
	textLines,
} from "./detail-layout";
import { Frame, PAD } from "./frame";
import { picture } from "./images";
import { clampText } from "./text";
import { COLORS } from "./theme";

export type { DetailArt, DetailItem, DetailSide } from "./detail-art";

export interface DetailCardModel {
	/** One sentence that says what the picture shows, for screen readers. */
	alt: string;
	art: DetailArt;
	/** Up to three figures along the bottom ("48 keys", "Price now"). */
	facts?: { label: string; value: string }[];
	/** The card type in the Titan-blue tag ("Coinflip", "Guild"). */
	kind: string;
	/** Who made it, above the title. */
	person?: { avatar: string | null; name: string } | null;
	/** Text under the title, or on its own (a post) when there is no title. */
	text?: string | null;
	title?: string | null;
}

const FACTS_MAX = 3;
const TEXT_MAX = 320;
const PERSON_AVATAR = 60;

function Byline({ avatar, name }: { avatar: string | null; name: string }) {
	return (
		<div
			style={{
				alignItems: "center",
				display: "flex",
				gap: 18,
				height: PERSON_AVATAR,
				marginBottom: PERSON_ROOM - PERSON_AVATAR,
			}}
		>
			{avatar ? (
				// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
				<img
					alt=""
					height={PERSON_AVATAR}
					src={avatar}
					style={{ borderRadius: PERSON_AVATAR / 2 }}
					width={PERSON_AVATAR}
				/>
			) : null}
			<div style={{ ...oneLine, fontSize: 30, fontWeight: 700, maxWidth: 460 }}>
				{name}
			</div>
		</div>
	);
}

function Facts({
	facts,
	text,
}: {
	facts: { label: string; value: string }[];
	text: Drawable;
}) {
	return (
		<div
			style={{
				bottom: 54,
				display: "flex",
				gap: 40,
				left: PAD,
				position: "absolute",
				width: DETAIL_TEXT,
			}}
		>
			{facts.map(({ label, value }) => (
				<div
					key={label}
					style={{ display: "flex", flexDirection: "column", gap: 6 }}
				>
					<div style={{ ...display(38, 1), display: "flex" }}>
						{text(value)}
					</div>
					<div style={muted(22)}>{text(label)}</div>
				</div>
			))}
		</div>
	);
}

export async function drawDetail(model: DetailCardModel, text: Drawable) {
	const title = text(model.title ?? "");
	const line = clampText(text(model.text ?? ""), TEXT_MAX);
	const facts = (model.facts ?? []).slice(0, FACTS_MAX);
	const name = text(model.person?.name ?? "");
	const [{ content, panel }, avatar] = await Promise.all([
		panelOf(model.art, text),
		name
			? picture(model.person?.avatar, {
					fit: "cover",
					format: "jpeg",
					height: PERSON_AVATAR,
					width: PERSON_AVATAR,
				})
			: null,
	]);
	const set = title ? LINE : QUOTE;
	return (
		<Frame
			kind={model.kind}
			panel={panel}
			panelContent={content}
			panelWidth={DETAIL_PANEL}
		>
			<div style={body(150, DETAIL_TEXT)}>
				{name ? <Byline avatar={avatar} name={name} /> : null}
				{title ? (
					<Heading
						lineHeight={TITLE_LINE}
						step={detailTitleStep(title)}
						text={title}
						width={DETAIL_TEXT}
					/>
				) : null}
				{line ? (
					<div
						style={{
							color: title ? COLORS.mutedForeground : COLORS.foreground,
							display: "block",
							fontSize: set.size,
							fontWeight: title ? 500 : 700,
							lineClamp: textLines({
								facts: facts.length > 0,
								person: name.length > 0,
								title,
							}),
							lineHeight: set.height,
							marginTop: title ? TITLE_GAP : 0,
							overflow: "hidden",
							width: DETAIL_TEXT,
						}}
					>
						{line}
					</div>
				) : null}
			</div>
			{facts.length > 0 ? <Facts facts={facts} text={text} /> : null}
		</Frame>
	);
}
