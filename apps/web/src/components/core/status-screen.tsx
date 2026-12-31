import type { ReactNode } from "react";

import { SceneArt, type SceneFile } from "@/components/core/scene-art";

/** Full-page status / error layout (legacy 400–503, banned, maintenance pages). */
export function StatusScreen({
	art,
	code,
	content,
	title,
	description,
	icon,
	children,
	errorBoundary,
}: {
	/** The community picture over the text; the icon is for a page without one. */
	art?: SceneFile;
	code?: ReactNode;
	/** Wider, left-aligned content under the description (the ban appeal). */
	content?: ReactNode;
	title: ReactNode;
	description?: ReactNode;
	icon?: ReactNode;
	children?: ReactNode;
	/** Marks a rendered error boundary (`data-error-boundary`) for the e2e crawl. */
	errorBoundary?: string;
}) {
	return (
		<div
			className="flex min-h-[70svh] flex-col items-center justify-center gap-4 px-4 py-16 text-center"
			// Only when set: an undefined prop still lands in the RSC payload
			// (`"data-error-boundary":"$undefined"`) of every page that embeds
			// the not-found screen.
			{...(errorBoundary ? { "data-error-boundary": errorBoundary } : {})}
		>
			{art ? (
				<SceneArt className="mb-2 max-w-md rounded-2xl" file={art} />
			) : null}
			{icon ? (
				<div className="text-muted-foreground [&_svg]:size-10">{icon}</div>
			) : null}
			{code ? (
				<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
					{code}
				</p>
			) : null}
			<h1 className="max-w-2xl text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
				{title}
			</h1>
			{description ? (
				<div className="max-w-prose text-balance text-[15px] text-muted-foreground">
					{description}
				</div>
			) : null}
			{content ? (
				<div className="w-full max-w-2xl pt-2 text-left">{content}</div>
			) : null}
			{children ? (
				<div className="flex flex-wrap items-center justify-center gap-2 pt-2">
					{children}
				</div>
			) : null}
			<p className="pt-6 text-muted-foreground text-xs">
				<span className="font-semibold text-foreground text-sm">
					© {new Date().getFullYear()} Titan
				</span>{" "}
				· Powered by Steam. Not affiliated with Valve.
			</p>
		</div>
	);
}
