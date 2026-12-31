/**
 * The share card of The Hunt (#387): what goes on and the nine cards as they
 * are now, the found ones bright and the others dark. Without a hunt it is
 * the nine dark cards and what the hunt is.
 */
import { HUNT_CARDS, type HuntAnswer } from "@hype/contracts/hunt";

import { Backdrop, body, type Drawable, Heading } from "./card-parts";
import { Frame } from "./frame";
import { picture } from "./images";
import { sectionTitleStep } from "./layout";
import { cardRead } from "./read";
import { clampText } from "./text";
import { COLORS } from "./theme";

/** A hunt moves on within minutes, so its card is drawn again this often. */
export const HUNT_CARD_SECONDS = 120;

const PANEL = 560;
const TEXT_WIDTH = 540;
const CARD = { gap: 14, height: 180, width: 128 } as const;
const GRID = 3 * CARD.width + 2 * CARD.gap;

export interface HuntCardModel {
	alt: string;
	cards: { card: number; found: boolean; image: string }[];
	line: string;
	title: string;
}

/** The words and cards for `answer`. */
export function huntCardModel({ hunt }: HuntAnswer): HuntCardModel {
	const found = new Set(
		hunt?.cards.filter((card) => card.foundAt).map((card) => card.card)
	);
	const model = {
		cards: HUNT_CARDS.map(({ card, image }) => ({
			card,
			found: found.has(card),
			image,
		})),
		title: "The Hunt",
	};
	if (hunt?.state === "won") {
		const winner = hunt.winner?.name || "A player";
		const most = (hunt.winnerCards ?? HUNT_CARDS.length) < HUNT_CARDS.length;
		return {
			...model,
			alt: `The Hunt on Titan: ${winner} won`,
			line: most
				? `${winner} had the most cards when the time was up and won.`
				: `${winner} held all nine cards first and won.`,
		};
	}
	if (hunt?.state === "over") {
		const line = "The time was up and nobody had a card. Nobody won this one.";
		return { ...model, alt: `The Hunt on Titan: ${line}`, line };
	}
	const line = hunt
		? `${found.size} of ${HUNT_CARDS.length} cards found. Hold all nine first and win ${hunt.prize?.name ?? "the prize"}.`
		: "Nine cards hidden on Titan's TF2 servers. The first to hold them all wins.";
	return { ...model, alt: `The Hunt on Titan: ${line}`, line };
}

/** What anybody sees now; null when the read fails (then the default card). */
export async function loadHunt(): Promise<HuntCardModel | null> {
	const answer = await cardRead<HuntAnswer>("/api/hunt", HUNT_CARD_SECONDS);
	return answer ? huntCardModel(answer) : null;
}

/** Drawer for cardImage (render.tsx). */
export async function drawHunt(model: HuntCardModel, text: Drawable) {
	const art = await Promise.all(
		model.cards.map(({ image }) =>
			picture(`/${image}`, {
				fit: "contain",
				format: "png",
				height: CARD.height - 16,
				width: CARD.width - 8,
			})
		)
	);
	return (
		<Frame
			kind="Event"
			panel={<Backdrop src={null} width={PANEL} />}
			panelContent={
				<div
					style={{
						display: "flex",
						flexWrap: "wrap",
						gap: CARD.gap,
						left: PANEL - GRID - 36,
						position: "absolute",
						top: (630 - 3 * CARD.height - 2 * CARD.gap) / 2,
						width: GRID,
					}}
				>
					{model.cards.map(({ card, found }, index) => (
						<div
							key={card}
							style={{
								alignItems: "flex-end",
								backgroundImage: found
									? "linear-gradient(180deg, #ef8a5a, #c23f3a 50%, #7a1c20)"
									: "linear-gradient(180deg, #33424f, #151c22)",
								borderRadius: 14,
								display: "flex",
								height: CARD.height,
								justifyContent: "center",
								overflow: "hidden",
								width: CARD.width,
							}}
						>
							{art[index] ? (
								// biome-ignore lint/performance/noImgElement: satori draws plain img
								<img
									alt=""
									height={CARD.height - 16}
									src={art[index]}
									style={{ opacity: found ? 1 : 0.16 }}
									width={CARD.width - 8}
								/>
							) : null}
						</div>
					))}
				</div>
			}
			panelWidth={PANEL}
		>
			<div style={body(176, TEXT_WIDTH)}>
				<Heading
					lineHeight={1.06}
					step={sectionTitleStep(model.title, TEXT_WIDTH)}
					text={text(model.title)}
					width={TEXT_WIDTH}
				/>
				<div
					style={{
						color: COLORS.mutedForeground,
						display: "block",
						fontSize: 28,
						fontWeight: 500,
						lineClamp: 4,
						lineHeight: 1.35,
						marginTop: 26,
						overflow: "hidden",
						width: TEXT_WIDTH - 20,
					}}
				>
					{text(clampText(model.line, 150))}
				</div>
			</div>
		</Frame>
	);
}
