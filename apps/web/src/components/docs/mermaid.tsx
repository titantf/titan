"use client";

import { useTheme } from "next-themes";
import { type CSSProperties, useEffect, useId, useState } from "react";

import { DiagramPanel } from "./diagram-panel";

/** The width in the first line of Mermaid's SVG, `viewBox="x y width height"`. */
const VIEW_BOX = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) /;

/** A flowchart, after its optional frontmatter: it takes the two node kinds. */
const FLOWCHART = /^(?:---[\s\S]*?---\s*)?(?:flowchart|graph)\b/;

/** Anything but letters and digits, dropped from the render id. */
const NOT_ID = /[^a-zA-Z0-9]/g;

/**
 * A CSS colour as #rrggbb, laid over `under` the way the page shows it, so
 * the site's oklch tokens (some see-through) reach Mermaid as plain colours.
 */
function solid(
	paint: CanvasRenderingContext2D,
	color: string,
	under: string,
	alpha = 1
): string {
	paint.globalAlpha = 1;
	paint.fillStyle = under;
	paint.fillRect(0, 0, 1, 1);
	paint.globalAlpha = alpha;
	paint.fillStyle = color || under;
	paint.fillRect(0, 0, 1, 1);
	const [red = 0, green = 0, blue = 0] = paint.getImageData(0, 0, 1, 1).data;
	return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The reader's own colours for Mermaid's base theme, read from the site's
 * tokens when the diagram renders: their light or dark mode and their accent
 * colour. Boxes sit on the soft panel without outlines. Flowcharts also get
 * two node kinds: `class id done` for where a flow ends well (the accent)
 * and `class id stop` for where it is refused or undone.
 */
function palette() {
	const style = getComputedStyle(document.documentElement);
	const token = (name: string) => style.getPropertyValue(name).trim();
	const paint = document
		.createElement("canvas")
		.getContext("2d", { willReadFrequently: true });
	if (paint === null) {
		return null;
	}
	const page = solid(paint, token("--background"), "#ffffff");
	const panel = solid(paint, token("--card"), page);
	const box = solid(paint, token("--muted"), panel);
	const text = solid(paint, token("--foreground"), panel);
	const line = solid(paint, token("--muted-foreground"), panel);
	const done = solid(paint, token("--brand"), panel);
	const doneText = solid(paint, token("--brand-foreground"), done);
	const stop = solid(paint, token("--destructive"), panel, 0.16);
	return {
		classes: [
			`classDef done fill:${done},stroke:${done},color:${doneText}`,
			`classDef stop fill:${stop},stroke:${stop},color:${text}`,
		].join("\n"),
		themeVariables: {
			background: "transparent",
			clusterBkg: page,
			clusterBorder: page,
			edgeLabelBackground: panel,
			fontFamily: getComputedStyle(document.body).fontFamily,
			fontSize: "14px",
			lineColor: line,
			mainBkg: box,
			nodeBorder: box,
			nodeTextColor: text,
			primaryBorderColor: box,
			primaryColor: box,
			primaryTextColor: text,
			secondaryColor: panel,
			tertiaryColor: panel,
			textColor: text,
			titleColor: text,
		},
	};
}

function naturalWidth(svg: string): number | null {
	const match = VIEW_BOX.exec(svg);
	return match ? Number(match[1]) : null;
}

type DiagramState =
	| { status: "loading" }
	| { status: "failed" }
	| { status: "ready"; svg: string; width: number | null };

/**
 * A ```mermaid code block of the docs, drawn in the browser (`remarkMdxMermaid`
 * turns the block into this component). The chart takes the page's own font
 * and the reader's colours, light or dark, on the docs' diagram panel. On a
 * phone a wide chart keeps its size and scrolls sideways.
 * Mermaid itself loads only on a page that has a chart.
 */
export function Mermaid({ chart }: { chart: string }) {
	const id = useId();
	const { resolvedTheme } = useTheme();
	const [state, setState] = useState<DiagramState>({ status: "loading" });

	useEffect(() => {
		let cancelled = false;

		const render = async () => {
			const { default: mermaid } = await import("mermaid");
			const colors = palette();
			mermaid.initialize({
				flowchart: { padding: 14, wrappingWidth: 280 },
				// Mermaid 12 defaults to a new layout and look; keep the classic
				// drawing unless a chart's frontmatter asks for another look.
				layout: "dagre",
				look: "classic",
				securityLevel: "strict",
				startOnLoad: false,
				theme: "base",
				themeVariables: colors?.themeVariables,
			});
			const source = chart.replaceAll("\\n", "\n");
			const { svg } = await mermaid.render(
				`mermaid-${id.replace(NOT_ID, "")}-${resolvedTheme ?? "light"}`,
				colors && FLOWCHART.test(source.trim())
					? `${source}\n${colors.classes}`
					: source
			);
			if (!cancelled) {
				setState({ status: "ready", svg, width: naturalWidth(svg) });
			}
		};

		render().catch(() => {
			if (!cancelled) {
				setState({ status: "failed" });
			}
		});

		return () => {
			cancelled = true;
		};
	}, [chart, id, resolvedTheme]);

	if (state.status === "failed") {
		return (
			<pre className="not-prose my-6 overflow-x-auto rounded-2xl bg-card p-4 text-sm">
				<code>{chart}</code>
			</pre>
		);
	}

	if (state.status === "loading") {
		return (
			<div
				aria-label="Loading diagram"
				className="not-prose my-6 min-h-40 animate-pulse rounded-2xl bg-card"
				role="status"
			/>
		);
	}

	return (
		<DiagramPanel>
			<div
				className="max-sm:[&_svg]:!max-w-none [&_svg]:mx-auto [&_svg]:h-auto max-sm:[&_svg]:w-(--diagram-w) sm:[&_svg]:max-w-full"
				// biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid's own SVG output, rendered with securityLevel "strict"
				dangerouslySetInnerHTML={{ __html: state.svg }}
				style={
					state.width
						? ({ "--diagram-w": `${state.width}px` } as CSSProperties)
						: undefined
				}
			/>
		</DiagramPanel>
	);
}
