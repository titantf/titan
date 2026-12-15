import { readFile } from "node:fs/promises";
import path from "node:path";
import { cn } from "@hype/ui/lib/utils";
import Image from "next/image";
import { cache } from "react";

import { diagramSvg, isDiagramSvg } from "@/lib/docs/diagram-svg";
import {
	type FigureName,
	figureFiles,
	figures,
	isFigureName,
} from "@/lib/docs/figures";

import { DiagramPanel } from "./diagram-panel";

interface FigureProps {
	/** Replaces the alt text of the registry. */
	alt?: string;
	/** A key of `figures` in apps/fumadocs/src/lib/figures.ts. */
	name: FigureName;
	/** Largest width to show the picture at, in px. Never above its own width. */
	width?: number;
}

/** Where the docs keep their drawings, from this app's folder. */
const FIGURES_DIR = path.join(
	process.cwd(),
	"..",
	"fumadocs",
	"public",
	"figures"
);

/** The size every section drawing (the picture that opens a section) has. */
const SECTION_DRAWING = { height: 460, width: 720 };

/**
 * The diagram of `name` in the reader's colours, or null when the figure is
 * a picture. Read while the page is built: the docs pages are static.
 */
const readDiagram = cache(async (name: FigureName) => {
	const svg = await readFile(
		path.join(FIGURES_DIR, `${name}.light.svg`),
		"utf8"
	);
	return isDiagramSvg(svg, name) ? diagramSvg(svg) : null;
});

/**
 * A drawn figure of the docs: `<Figure name="commit-reveal" />`.
 *
 * A diagram (flow chart, sequence, states) is drawn into the page in the
 * site's tokens, on a soft panel: it follows light and dark mode and the
 * reader's accent colour. On a phone it keeps its size and scrolls sideways.
 *
 * A picture shows its light drawing in light mode and its dark one in dark
 * mode. The switch is CSS on the `.dark` class, so only the picture of the
 * mode in use is in the accessibility tree. It shrinks with a narrow column
 * and is never stretched wider than it was drawn; a section drawing is kept
 * low enough for the page's first lines to show under it.
 */
export async function Figure({ alt, name, width }: FigureProps) {
	// MDX is not type checked, so a misspelt name must stop the build here.
	if (!isFigureName(name)) {
		throw new Error(
			`<Figure name="${String(name)}" />: no such figure in apps/fumadocs/src/lib/figures.ts`
		);
	}
	const figure = figures[name];
	const shown = Math.min(width ?? figure.width, figure.width);
	const diagram = await readDiagram(name);

	if (diagram !== null) {
		return (
			<DiagramPanel>
				<div
					aria-label={alt ?? figure.alt}
					className="docs-diagram w-max sm:w-auto [&>svg]:mx-auto [&>svg]:block max-sm:[&>svg]:max-w-none sm:[&>svg]:max-w-full"
					// biome-ignore lint/security/noDangerouslySetInnerHtml: a drawing file of this repo (apps/fumadocs/public/figures), read at build time
					dangerouslySetInnerHTML={{ __html: diagram }}
					role="img"
				/>
			</DiagramPanel>
		);
	}

	const files = figureFiles[name];
	const opensSection =
		figure.width === SECTION_DRAWING.width &&
		figure.height === SECTION_DRAWING.height;
	const picture = {
		alt: alt ?? figure.alt,
		height: figure.height,
		loading: "lazy",
		style: { maxWidth: `min(100%, ${shown}px)` },
		// The files are final SVG: nothing for the image optimiser to do.
		unoptimized: true,
		width: figure.width,
	} as const;
	const size = cn("mx-auto h-auto", opensSection && "max-h-72 w-auto");

	return (
		<div className="not-prose my-6">
			<Image
				{...picture}
				className={cn(size, "block dark:hidden")}
				src={files.light}
			/>
			<Image
				{...picture}
				className={cn(size, "hidden dark:block")}
				src={files.dark}
			/>
		</div>
	);
}
