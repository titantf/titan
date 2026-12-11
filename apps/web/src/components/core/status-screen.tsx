import type { ReactNode } from "react";

/** Full-page status / error layout (legacy 400–503, banned, maintenance pages). */
export function StatusScreen({
	code,
	title,
	description,
	icon,
	children,
	errorBoundary,
}: {
	code?: ReactNode;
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
				<p className="font-mono text-6xl font-semibold tracking-tighter">
					{code}
				</p>
			) : null}
			<h1 className="text-xl font-semibold tracking-tight">{title}</h1>
			{description ? (
				<div className="text-muted-foreground max-w-md text-sm text-balance">
					{description}
				</div>
			) : null}
			{children ? (
				<div className="flex flex-wrap items-center justify-center gap-2 pt-2">
					{children}
				</div>
			) : null}
			<p className="text-muted-foreground pt-6 text-xs">
				© {new Date().getFullYear()} titan.tf · Powered by Steam. Not affiliated
				with Valve.
			</p>
		</div>
	);
}
