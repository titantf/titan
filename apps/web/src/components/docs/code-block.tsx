"use client";

import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, CopyIcon } from "lucide-react";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import "@/docs.css";

/** How long the tick stays after a copy, in ms. */
const COPIED_MS = 1600;

type CodeBlockProps = ComponentProps<"pre"> & {
	/** Set by the highlighter (an inline SVG as text); the block shows none. */
	icon?: unknown;
	/** The file name or label of a fence: ```js title="verify.js". */
	title?: string;
};

/**
 * A fenced code block of the docs: a soft panel in the site's own fill (no
 * outline), the fence's title over it when it has one, and a button that
 * copies the code. The colours of the code come from the highlighter's two
 * themes (docs.css picks the light or the dark one).
 */
export function CodeBlock({
	children,
	className,
	icon: _icon,
	style: _style,
	title,
	...props
}: CodeBlockProps) {
	const code = useRef<HTMLPreElement>(null);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) {
			return;
		}
		const timer = setTimeout(() => setCopied(false), COPIED_MS);
		return () => clearTimeout(timer);
	}, [copied]);

	const copy = async () => {
		try {
			await navigator.clipboard.writeText(code.current?.textContent ?? "");
			setCopied(true);
		} catch {
			// No clipboard access (an old browser, a blocked permission): the
			// code is still on the page to select by hand.
		}
	};

	return (
		<figure className="docs-code not-prose group/code relative my-6 overflow-hidden rounded-2xl bg-muted">
			{title ? (
				<figcaption className="px-4 pt-3 font-semibold text-muted-foreground text-xs">
					{title}
				</figcaption>
			) : null}
			<pre
				{...props}
				className={cn(
					"overflow-x-auto p-4 pr-12 text-[13px] leading-relaxed",
					className
				)}
				ref={code}
			>
				{children}
			</pre>
			{/* It waits for the pointer only where there is one. */}
			<button
				aria-label={copied ? "Copied" : "Copy the code"}
				className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-background/80 text-muted-foreground outline-none transition-[color,opacity] after:absolute pointer-coarse:after:-inset-1.5 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/code:opacity-100 md:pointer-fine:opacity-0"
				onClick={copy}
				type="button"
			>
				{copied ? (
					<CheckIcon aria-hidden="true" className="size-4 text-success" />
				) : (
					<CopyIcon aria-hidden="true" className="size-4" />
				)}
			</button>
		</figure>
	);
}
