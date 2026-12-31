/**
 * The forum thread card: category and title left, the author and reply count
 * in the panel on a blurred copy of the author's avatar.
 */
import {
	Backdrop,
	body,
	type Drawable,
	Heading,
	oneLine,
	type PanelPictures,
	shadow,
} from "./card-parts";
import { Frame, Mark } from "./frame";
import { threadTitleStep } from "./layout";
import type { ThreadCardModel } from "./models";
import { COLORS } from "./theme";

const THREAD_PANEL = 420;
/** The author's column: clear of the panel's slant and of the card's edge. */
const AUTHOR = { left: 58, width: 318 } as const;

export function ThreadCard({
	model,
	pictures,
	text,
}: {
	model: ThreadCardModel;
	pictures: PanelPictures;
	text: Drawable;
}) {
	const heading = text(model.title);
	const author = text(model.author.name);
	const category = model.category ? text(model.category.name) : "";
	const avatar = pictures.front;
	// On the blue slab the author is set in ink.
	const ink = !avatar;
	return (
		<Frame
			kind="Forum"
			panel={
				<Backdrop
					src={avatar ? pictures.backdrop : null}
					width={THREAD_PANEL}
				/>
			}
			panelContent={
				<div
					style={{
						alignItems: "center",
						display: "flex",
						flexDirection: "column",
						gap: 8,
						left: AUTHOR.left,
						position: "absolute",
						top: 150,
						width: AUTHOR.width,
					}}
				>
					{avatar ? (
						// biome-ignore lint/performance/noImgElement: satori draws <img>, not next/image.
						<img
							alt=""
							height={200}
							src={avatar}
							style={{
								borderRadius: 100,
								boxShadow: shadow,
								marginBottom: 18,
							}}
							width={200}
						/>
					) : (
						<div
							style={{
								display: "flex",
								height: 200,
								justifyContent: "center",
								marginBottom: 18,
							}}
						>
							<Mark color={COLORS.brandInk} height={200} />
						</div>
					)}
					{author ? (
						<div
							style={{
								...oneLine,
								color: ink ? COLORS.brandInk : "#ffffff",
								fontSize: 34,
								fontWeight: 700,
								maxWidth: AUTHOR.width,
							}}
						>
							{author}
						</div>
					) : null}
					<div
						style={{
							color: ink ? COLORS.brandInk : "rgba(255, 255, 255, 0.82)",
							display: "flex",
							fontSize: 26,
							fontWeight: 500,
						}}
					>
						{model.replies}
					</div>
				</div>
			}
			panelWidth={THREAD_PANEL}
		>
			<div style={body(168, 700)}>
				{category ? (
					<div
						style={{
							alignItems: "center",
							display: "flex",
							fontSize: 26,
							fontWeight: 700,
							gap: 12,
						}}
					>
						<div
							style={{
								backgroundColor:
									model.category?.color ?? COLORS.mutedForeground,
								borderRadius: 8,
								display: "flex",
								height: 16,
								width: 16,
							}}
						/>
						<div style={{ ...oneLine, maxWidth: 660 }}>{category}</div>
					</div>
				) : null}
				{heading ? (
					<div style={{ display: "flex", marginTop: category ? 26 : 0 }}>
						<Heading
							lineHeight={1.1}
							step={threadTitleStep(heading)}
							text={heading}
							width={700}
						/>
					</div>
				) : null}
			</div>
		</Frame>
	);
}
