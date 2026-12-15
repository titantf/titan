/**
 * The docs' pre-drawn diagrams (flow charts, sequence and state diagrams in
 * apps/fumadocs/public/figures) redrawn in the reader's own colours.
 *
 * Each file was drawn once with a fixed grey palette, one section colour and
 * an embedded font. `diagramSvg` swaps every colour for a site token, so one
 * drawing follows light and dark mode and the reader's accent colour, and it
 * takes the page's font. Boxes read by fill: an outline gets the colour of its
 * own box.
 */

/**
 * What a colour of a drawing stands for, and the site's colour for it. The
 * accent is a soft fill over the panel, as the docs' callouts use it.
 * `docs.css` has the same list for the colours a file sets as attributes.
 */
const PAINTS = {
	accent: "color-mix(in oklab,var(--brand) 20%,var(--card))",
	box: "var(--muted)",
	line: "var(--muted-foreground)",
	panel: "var(--card)",
	text: "var(--foreground)",
} as const;

type Paint = keyof typeof PAINTS;

const EMBEDDED_FONT = /@font-face\{[^}]*\}/g;
const DOCS_FONT = /"?TitanDocs"?(?:\s*,\s*sans-serif)?/g;
const HEX = "#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z_-])";
const HEX_COLOR = new RegExp(HEX, "gi");
const RGB_COLOR =
	/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/g;
/** A colour set as an attribute: CSS variables do not work there. */
const COLOR_ATTRIBUTE = new RegExp(
	`\\b(fill|stroke|stop-color|flood-color)="(${HEX}|black|white)"`,
	"gi"
);
const ROOT_SIZE = /^<svg width="(\d+)" height="(\d+)"/;

/**
 * Red, green and blue this close together (of 255) make a grey. The drawings'
 * greys are exact; their palest section tint is 8 apart.
 */
const GREY_SPREAD = 3;

/**
 * What one colour of a light drawing stands for. A grey is text, a line, a
 * box or the panel, by how light it is. Any other colour is the section
 * colour of the old docs: it becomes the reader's accent.
 */
function paintOf(red: number, green: number, blue: number): Paint {
	if (Math.max(red, green, blue) - Math.min(red, green, blue) > GREY_SPREAD) {
		return "accent";
	}
	const light = (red + green + blue) / 3 / 255;
	if (light < 0.25) {
		return "text";
	}
	if (light < 0.68) {
		return "line";
	}
	return light < 0.985 ? "box" : "panel";
}

function paintOfName(color: string): Paint {
	const name = color.toLowerCase();
	if (name === "black") {
		return "text";
	}
	if (name === "white") {
		return "panel";
	}
	const digits = name.slice(1);
	const [red = 0, green = 0, blue = 0] =
		digits.length === 3
			? [...digits].map((digit) => Number.parseInt(digit + digit, 16))
			: [0, 2, 4].map((at) => Number.parseInt(digits.slice(at, at + 2), 16));
	return paintOf(red, green, blue);
}

function fromRgb(red: string, green: string, blue: string, alpha?: string) {
	const solid = PAINTS[paintOf(Number(red), Number(green), Number(blue))];
	const share = alpha === undefined ? 1 : Number(alpha);
	return share < 1
		? `color-mix(in oklab,${solid} ${Math.round(share * 100)}%,transparent)`
		: solid;
}

/** True for a diagram file of `name`: those carry the id `m-<name>-light`. */
export function isDiagramSvg(svg: string, name: string): boolean {
	return svg.includes(`id="m-${name}-light"`);
}

/**
 * The light drawing of a diagram, in site tokens and the page's font. A colour
 * in a style becomes the token itself. A colour in an attribute becomes
 * `data-<attribute>="<paint>"`, which `docs.css` colours at the low weight an
 * attribute has, so the drawing's own style rules still win over it.
 */
export function diagramSvg(svg: string): string {
	return svg
		.replace(EMBEDDED_FONT, "")
		.replace(DOCS_FONT, "inherit")
		.replace(
			COLOR_ATTRIBUTE,
			(_all, attribute: string, color: string) =>
				`data-${attribute.toLowerCase()}="${paintOfName(color)}"`
		)
		.replace(HEX_COLOR, (color) => PAINTS[paintOfName(color)])
		.replace(RGB_COLOR, (_color, red, green, blue, alpha) =>
			fromRgb(red, green, blue, alpha)
		)
		.replace(
			ROOT_SIZE,
			'<svg width="$1" height="$2" style="height:auto" aria-hidden="true"'
		);
}
