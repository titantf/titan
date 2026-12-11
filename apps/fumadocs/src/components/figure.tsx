import Image from "next/image";
import type { FigureName } from "@/lib/figures";
import { figures, isFigureName } from "@/lib/figures";

interface FigureProps {
	/** Replaces the alt text of the registry. */
	alt?: string;
	/** A key of `figures` in `src/lib/figures.ts`. */
	name: FigureName;
	/** Largest width to show the picture at, in px. Never above its own width. */
	width?: number;
}

/**
 * A pre-rendered picture from `public/figures`: `<Figure name="commit-reveal" />`.
 *
 * Shows `<name>.light.svg` in light mode and `<name>.dark.svg` in dark mode.
 * The switch is CSS on the `.dark` class, so it works without JavaScript and
 * only the picture of the active mode is in the accessibility tree. The
 * picture keeps its own size, shrinks with a narrow column and is never
 * stretched wider than it was drawn. Picture only: no caption and no label.
 */
export function Figure({ alt, name, width }: FigureProps) {
	// MDX is not type checked, so a misspelt name must stop the build here.
	if (!isFigureName(name)) {
		throw new Error(
			`<Figure name="${String(name)}" />: no such figure in src/lib/figures.ts`
		);
	}
	const figure = figures[name];
	const shown = Math.min(width ?? figure.width, figure.width);
	const picture = {
		alt: alt ?? figure.alt,
		height: figure.height,
		loading: "lazy",
		style: { maxWidth: `min(100%, ${shown}px)` },
		// The files are final SVG: nothing for the image optimiser to do.
		unoptimized: true,
		width: figure.width,
	} as const;

	return (
		<div className="not-prose my-6">
			<Image
				{...picture}
				className="mx-auto block h-auto dark:hidden"
				src={`/figures/${name}.light.svg`}
			/>
			<Image
				{...picture}
				className="mx-auto hidden h-auto dark:block"
				src={`/figures/${name}.dark.svg`}
			/>
		</div>
	);
}
