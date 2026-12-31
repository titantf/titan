/**
 * The docs card: the docs section, the page title and its description on
 * the left, the ink mark on the Titan-blue slab in the panel. The pages are
 * compiled into the build (lib/docs/source.ts), so there is no API read.
 */
import { docsPlace } from "@/lib/docs/menu";
import { docsSource } from "@/lib/docs/source";

import { body, type Drawable, Heading, oneLine } from "./card-parts";
import { docsSection } from "./docs-section";
import { BlueSlab, Frame, PanelMark } from "./frame";
import { threadTitleStep } from "./layout";
import { clampText } from "./text";
import { COLORS } from "./theme";

const DOCS_PANEL = 380;
const TEXT_WIDTH = 720;

export interface DocsCardModel {
	alt: string;
	description: string;
	/** The folder the page is in ("Casino"), when it is not the page itself. */
	section: string | null;
	title: string;
}

/** The card of the docs page at `slug` (below /docs), or null when there is none. */
export function loadDocs(
	slug: string[] | undefined
): Promise<DocsCardModel | null> {
	const page = slug?.length ? docsSource.getPage(slug) : undefined;
	if (!(slug && page)) {
		return Promise.resolve(null);
	}
	const { title } = page.data;
	return Promise.resolve({
		alt: `${title}: titan.tf docs`,
		description: page.data.description ?? "",
		section: docsSection({
			folder: docsSource.getPage(slug.slice(0, -1))?.data.title,
			menu: docsPlace(page.url).section?.title,
			slug,
			title,
		}),
		title,
	});
}

export function DocsCard({
	model,
	text,
}: {
	model: DocsCardModel;
	text: Drawable;
}) {
	const heading = text(model.title);
	const section = model.section ? text(model.section) : "";
	const description = text(clampText(model.description, 165));
	return (
		<Frame
			kind="Docs"
			panel={<BlueSlab width={DOCS_PANEL} />}
			panelContent={<PanelMark height={180} top={225} width={DOCS_PANEL} />}
			panelWidth={DOCS_PANEL}
		>
			<div style={body(168, TEXT_WIDTH)}>
				{section ? (
					<div
						style={{
							...oneLine,
							color: COLORS.mutedForeground,
							fontSize: 28,
							fontWeight: 700,
							maxWidth: TEXT_WIDTH,
						}}
					>
						{section}
					</div>
				) : null}
				{heading ? (
					<div style={{ display: "flex", marginTop: section ? 22 : 0 }}>
						<Heading
							lineHeight={1.1}
							step={{ ...threadTitleStep(heading), lines: 2 }}
							text={heading}
							width={TEXT_WIDTH}
						/>
					</div>
				) : null}
				{description ? (
					<div
						style={{
							color: COLORS.mutedForeground,
							display: "block",
							fontSize: 28,
							fontWeight: 500,
							lineClamp: 4,
							lineHeight: 1.35,
							marginTop: 24,
							overflow: "hidden",
							width: TEXT_WIDTH - 40,
						}}
					>
						{description}
					</div>
				) : null}
			</div>
		</Frame>
	);
}

/** Drawer for cardImage (render.tsx). */
export const drawDocs = (model: DocsCardModel, text: Drawable) =>
	Promise.resolve(<DocsCard model={model} text={text} />);
