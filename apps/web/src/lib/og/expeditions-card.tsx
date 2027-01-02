/**
 * The share card of pet expeditions (#6995): the pictures of the three maps
 * that are open today only, and what a trip is.
 */
import { dailyPlaces, placeMap } from "@hype/contracts/pets/expeditions";

import { mapPictureUrl } from "@/components/servers/modes";
import { loadMapCovers } from "@/lib/map-covers";

import { Backdrop, body, type Drawable, display, Heading } from "./card-parts";
import { Frame } from "./frame";
import { picture } from "./images";
import { sectionTitleStep } from "./layout";
import { COLORS } from "./theme";

/** The maps change at midnight UTC: the card follows within this time. */
export const EXPEDITIONS_CARD_SECONDS = 1800;

const PANEL = 560;
const TEXT_WIDTH = 540;
const PICTURE = { gap: 18, height: 174, width: 372 } as const;

export interface ExpeditionsCardModel {
	alt: string;
	line: string;
	maps: { name: string; picture: string }[];
	title: string;
}

/** The card of the UTC day `now` is in; without covers a map shows its mode. */
export async function loadExpeditions(
	now = new Date()
): Promise<ExpeditionsCardModel> {
	const covers = (await loadMapCovers()) ?? new Map<string, string>();
	const maps = dailyPlaces(now).map((place) => ({
		name: place.name,
		picture: mapPictureUrl(covers, placeMap(place)),
	}));
	return {
		alt: `Pet expeditions on Titan, today to ${maps.map(({ name }) => name).join(", ")}`,
		line: "Send your pets to a map. They come home with credits, XP and sometimes an egg.",
		maps,
		title: "Pet expeditions",
	};
}

/** Drawer for cardImage (render.tsx). */
export async function drawExpeditions(
	model: ExpeditionsCardModel,
	text: Drawable
) {
	const art = await Promise.all(
		model.maps.map((map) =>
			picture(map.picture, {
				fit: "cover",
				format: "jpeg",
				height: PICTURE.height,
				width: PICTURE.width,
			})
		)
	);
	return (
		<Frame
			kind="Pets"
			panel={<Backdrop src={null} width={PANEL} />}
			panelContent={
				<div
					style={{
						display: "flex",
						flexDirection: "column",
						gap: PICTURE.gap,
						left: PANEL - PICTURE.width - 36,
						position: "absolute",
						top: (630 - 3 * PICTURE.height - 2 * PICTURE.gap) / 2,
						width: PICTURE.width,
					}}
				>
					{model.maps.map(({ name }, index) => (
						<div
							key={name}
							style={{
								backgroundColor: COLORS.brandInk,
								borderRadius: 16,
								display: "flex",
								height: PICTURE.height,
								overflow: "hidden",
								position: "relative",
								width: PICTURE.width,
							}}
						>
							{art[index] ? (
								// biome-ignore lint/performance/noImgElement: satori draws plain img
								<img
									alt=""
									height={PICTURE.height}
									src={art[index]}
									width={PICTURE.width}
								/>
							) : null}
							<div
								style={{
									...display(26, 1.1),
									backgroundImage:
										"linear-gradient(180deg, rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.8))",
									bottom: 0,
									color: COLORS.foreground,
									display: "flex",
									left: 0,
									padding: "44px 18px 14px",
									position: "absolute",
									width: PICTURE.width,
								}}
							>
								{text(name)}
							</div>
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
					{text(model.line)}
				</div>
			</div>
		</Frame>
	);
}
