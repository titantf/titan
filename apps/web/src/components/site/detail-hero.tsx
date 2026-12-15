import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";
import { preload } from "react-dom";

/**
 * The top of a detail page (12 Dec 2026): the hero card of an Updates entry,
 * shared by every record with a page of its own (an update, a blog post, a
 * patch note, a battle pass, a guild, a market item). Its art fills it when
 * there is some, the text on a scrim of the page colour; else a wash of its
 * accent colour (`upd-k-<kind>` from updates.css, a colour of its own such
 * as a guild's, or the site's), striped on a Major one. Chips above the
 * title, the date and author line under it; a picture of the thing itself
 * (a guild's banner, an item) beside the text. No border or ring: the fill
 * is the edge.
 */
export function DetailHero({
	accent,
	accentClass = "upd-k-site",
	art,
	aside,
	chips,
	children,
	className,
	major = false,
	media,
	meta,
	summary,
	title,
}: {
	/** A colour of the record's own (any CSS colour), over `accentClass`. */
	accent?: string;
	/** The colour class, e.g. kindClass("patch"). */
	accentClass?: string;
	/** A picture behind the title. */
	art?: string | null;
	/** A column to the right from `lg`, e.g. a price and the buy buttons. */
	aside?: ReactNode;
	chips?: ReactNode;
	/** Under the meta line, e.g. the page's numbers or actions. */
	children?: ReactNode;
	className?: string;
	/** The larger hero of seasons, holiday events and big launches. */
	major?: boolean;
	/** The thing itself beside the text (beside it from `md`, above it on a phone). */
	media?: ReactNode;
	/** The date and author line. */
	meta?: ReactNode;
	summary?: ReactNode;
	title: ReactNode;
}) {
	if (art) {
		// A CSS background is invisible to the preload scanner: announce it so
		// the LCP image starts with the HTML.
		preload(art, { as: "image", fetchPriority: "high" });
	}
	const style = {
		...(accent ? { "--upd": accent, "--upd-text": "var(--foreground)" } : {}),
		...(art ? { "--upd-cover": `url(${JSON.stringify(art)})` } : {}),
	} as CSSProperties;
	return (
		<header
			className={cn("upd-hero", accentClass, className)}
			data-cover={art ? "" : undefined}
			data-major={major ? "" : undefined}
			style={accent || art ? style : undefined}
		>
			<div
				className={cn(
					"px-5 pb-6 sm:px-9",
					major ? "pt-16 sm:pt-24 sm:pb-9" : "pt-8 sm:pt-10 sm:pb-8",
					art && "upd-hero-scrim",
					art && (major ? "pt-40 sm:pt-56" : "pt-28 sm:pt-40"),
					aside &&
						"grid gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
				)}
			>
				<div
					className={cn(
						"min-w-0",
						media && "flex flex-col gap-x-9 gap-y-5 md:flex-row md:items-center"
					)}
				>
					{media ? <div className="shrink-0">{media}</div> : null}
					<div className="min-w-0 flex-1 space-y-4">
						{chips ? (
							<div className="flex flex-wrap items-center gap-1.5">{chips}</div>
						) : null}
						<h1
							className={cn(
								"text-balance break-words font-display font-extrabold uppercase",
								major
									? "text-[clamp(2rem,6.5vw,3.75rem)] leading-[0.92]"
									: "text-[clamp(1.625rem,4.5vw,2.5rem)] leading-[0.95]"
							)}
						>
							{title}
						</h1>
						{summary ? (
							<p className="max-w-prose text-base text-foreground/85 sm:text-lg">
								{summary}
							</p>
						) : null}
						{meta}
						{children}
					</div>
				</div>
				{aside}
			</div>
		</header>
	);
}
