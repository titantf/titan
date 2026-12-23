import type { ReactNode } from "react";

/** Full-page status / error layout (legacy 400–503, banned, maintenance pages). */
export function StatusScreen({
	code,
	content,
	title,
	description,
	icon,
	children,
	errorBoundary,
}: {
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
			{icon ? (
				<div className="text-muted-foreground [&_svg]:size-10">{icon}</div>
			) : null}
			{code ? (
				<p className="font-mono font-semibold text-6xl tracking-tighter">
					{code}
				</p>
			) : null}
			<h1 className="font-semibold text-xl tracking-tight">{title}</h1>
			{description ? (
				<div className="max-w-md text-balance text-muted-foreground text-sm">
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
