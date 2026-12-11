"use client";

import { useTheme } from "fumadocs-ui/provider/base";
import type { CSSProperties } from "react";
import { useEffect, useId, useRef, useState } from "react";

/** The width in the first line of Mermaid's SVG, `viewBox="x y width height"`. */
const VIEW_BOX = /viewBox="[-\d.]+ [-\d.]+ (?<width>[\d.]+) /u;

/** A flowchart, after its optional frontmatter: it takes the two node kinds. */
const FLOWCHART = /^(?:---[\s\S]*?---\s*)?(?:flowchart|graph)\b/u;

/** Anything but letters and digits, dropped from the render id. */
const NOT_ID = /[^a-zA-Z0-9]/gu;

/**
 * A CSS colour as #rrggbb, laid over `under` the way the page shows it, so
 * the docs' oklch tokens (some see-through) reach Mermaid as plain colours.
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
	const [red, green, blue] = paint.getImageData(0, 0, 1, 1).data;
	return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The site's colours for Mermaid's base theme, read from the docs tokens in
 * `global.css` when the diagram renders. Boxes sit on the soft panel without
 * borders. Flowcharts also get two node kinds: `class id done` for where a
 * flow ends well (the ink colour) and `class id stop` for where it is
 * refused or undone.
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
	const page = solid(paint, token("--color-fd-background"), "#ffffff");
	const panel = solid(paint, token("--color-fd-card"), page);
	const box = solid(paint, token("--color-fd-accent"), panel);
	const text = solid(paint, token("--color-fd-foreground"), panel);
	const line = solid(paint, token("--color-fd-muted-foreground"), panel);
	const done = solid(paint, token("--color-fd-primary"), panel);
	const doneText = solid(paint, token("--color-fd-primary-foreground"), done);
	const stop = solid(paint, token("--color-fd-error"), panel, 0.16);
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
 * A ```mermaid code block, drawn in the browser (`remarkMdxMermaid` turns the
 * block into this component). The chart takes the page's own font and the
 * site's colours, light or dark, on a soft panel. On a phone a wide chart
 * keeps its size and scrolls sideways, with a hint that says so. A sketch
 * can ask for the hand-drawn look in its frontmatter:
 * `config: look: handDrawn`.
 */
export function Mermaid({ chart }: { chart: string }) {
	const id = useId();
	const { resolvedTheme } = useTheme();
	const [state, setState] = useState<DiagramState>({ status: "loading" });
	const [wide, setWide] = useState(false);
	const scroller = useRef<HTMLDivElement>(null);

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

	useEffect(() => {
		const element = scroller.current;
		if (state.status !== "ready" || element === null) {
			return;
		}
		const measure = () => {
			const overflows = element.scrollWidth > element.clientWidth + 1;
			setWide(overflows);
			if (overflows) {
				element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
			}
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [state]);

	if (state.status === "failed") {
		return (
			<pre className="bg-fd-card my-6 overflow-x-auto rounded-xl p-4 text-sm">
				<code>{chart}</code>
			</pre>
		);
	}

	if (state.status === "loading") {
		return (
			<div
				aria-label="Loading diagram"
				className="not-prose bg-fd-card my-6 min-h-40 animate-pulse rounded-xl"
				role="status"
			/>
		);
	}

	return (
		<figure className="not-prose bg-fd-card my-6 rounded-xl">
			<div
				className="overflow-x-auto overscroll-x-contain p-4 [&_svg]:mx-auto [&_svg]:h-auto max-sm:[&_svg]:w-[var(--diagram-w)] max-sm:[&_svg]:!max-w-none sm:[&_svg]:max-w-full"
				// biome-ignore lint/security/noDangerouslySetInnerHtml: Mermaid's own SVG output, rendered with securityLevel "strict"
				dangerouslySetInnerHTML={{ __html: state.svg }}
				ref={scroller}
				style={
					state.width
						? ({ "--diagram-w": `${state.width}px` } as CSSProperties)
						: undefined
				}
			/>
			{wide ? (
				<figcaption className="text-fd-muted-foreground flex items-center justify-center gap-1.5 pb-3 text-xs sm:hidden">
					<svg
						aria-hidden="true"
						className="size-3.5"
						fill="none"
						stroke="currentColor"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="2"
						viewBox="0 0 24 24"
					>
						<path d="m18 8 4 4-4 4M2 12h20M6 8l-4 4 4 4" />
					</svg>
					Swipe sideways
				</figcaption>
			) : null}
		</figure>
	);
}
