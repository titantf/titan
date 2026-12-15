import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

const TITLE =
	"text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]";

/**
 * Standard page title row (title, optional description and actions). The
 * title is set in the display face; status chips go in `badge`: next to the
 * <h1>, not inside the heading text.
 */
export function PageHeader({
	title,
	description,
	actions,
	badge,
	className,
}: {
	title: ReactNode;
	description?: ReactNode;
	actions?: ReactNode;
	badge?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex flex-wrap items-end justify-between gap-x-3 gap-y-4 pb-5",
				className
			)}
		>
			<div className="min-w-0 space-y-1.5">
				{badge ? (
					<div className="flex flex-wrap items-center gap-2">
						<h1 className={TITLE}>{title}</h1>
						{badge}
					</div>
				) : (
					<h1 className={TITLE}>{title}</h1>
				)}
				{description ? (
					<p className="max-w-prose text-[15px] text-muted-foreground">
						{description}
					</p>
				) : null}
			</div>
			{actions ? (
				<div className="flex flex-wrap items-center gap-2">{actions}</div>
			) : null}
		</div>
	);
}

/**
 * The space above a page's first heading or panel (24px on a phone, 40px from
 * `md`) is set once, on <main> in app/(site)/layout.tsx, as `--page-top`.
 * Pages add no top space of their own; this token stays empty so older
 * imports keep working.
 */
export const PAGE_TOP = "";

/**
 * The opt-out from the layout's page top, only for a full-screen scene that
 * fills the window edge to edge (Return of the Legends' opening, the farm on
 * a phone): a strip of backdrop above it would read as a gap. Put
 * `{...PAGE_FLUSH}` on the scene; its words still sit well clear of the top.
 * A band or card that keeps side margins takes the page top like any page.
 */
export const PAGE_FLUSH = { "data-page-flush": "" } as const;

/** The layout's page top from `md` only: a scene that bleeds on a phone. */
export const PAGE_TOP_DESKTOP = "md:pt-(--page-top)";

/**
 * Centered page container used by (site) pages. `data-page` lets "Full width"
 * in Settings widen the wide ones (src/site-looks.css).
 */
export function PageContainer({
	children,
	className,
	"data-shell-wide": wide,
}: {
	children: ReactNode;
	className?: string;
	/** Lets the page use the full window width (see the site layout). */
	"data-shell-wide"?: boolean;
}) {
	return (
		<div
			className={cn("mx-auto w-full max-w-6xl px-4 pb-6 md:px-6", className)}
			data-page=""
			data-shell-wide={wide ? "" : undefined}
		>
			{children}
		</div>
	);
}
