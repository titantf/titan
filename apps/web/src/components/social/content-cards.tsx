import { Badge } from "@hype/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";

import { SnowCap } from "@/components/seasonal/snow-cap";
import { Highlight } from "@/components/site/highlight";

import type { BlogCard, PatchCard } from "./types";

/** Cards in the first grid row at the widest breakpoint (lg:grid-cols-3). */
const FIRST_ROW = 3;

export const fmtDate = (iso: string) =>
	new Date(iso).toLocaleDateString("en-US", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});

export const patchHref = (number: string) =>
	`/patches/${encodeURIComponent(number)}` as Route;
export const blogHref = (id: string) => `/blog/${id}` as Route;

/** Deterministic monochrome gradient when an item has no banner (legacy used random backgrounds). */
function Banner({
	src,
	label,
	priority,
}: {
	src: string;
	label: string;
	priority: boolean;
}) {
	if (src) {
		// An <img>, not a CSS background: the preload scanner finds it and the
		// first row (often the LCP element) loads eagerly at high priority.
		return (
			// biome-ignore lint/performance/noImgElement: staff banners on arbitrary https hosts (no next/image loader)
			<img
				alt={label}
				className="bg-muted aspect-[16/7] w-full rounded-t-lg object-cover"
				decoding="async"
				fetchPriority={priority ? "high" : undefined}
				height={350}
				loading={priority ? "eager" : "lazy"}
				src={src}
				width={800}
			/>
		);
	}
	return (
		<div className="from-muted to-background flex aspect-[16/7] w-full items-end rounded-t-lg bg-gradient-to-br p-3">
			<span className="text-muted-foreground font-mono text-xs">{label}</span>
		</div>
	);
}

function CardShell({
	href,
	banner,
	bannerLabel,
	title,
	date,
	pinned,
	draft,
	priority,
	snippet,
	words,
}: {
	href: Route;
	/** First-row card: eager, high-priority banner. */
	priority: boolean;
	banner: string;
	bannerLabel: string;
	title: string;
	date: string;
	pinned: boolean;
	draft: boolean;
	/** Search: the text around the match when the title does not show it. */
	snippet?: string;
	/** Search: the words to mark. */
	words: readonly string[];
}) {
	return (
		<Link
			className="group bg-card hover:bg-muted/40 relative block rounded-lg border transition-colors"
			href={href}
		>
			<SnowCap />
			<Banner label={bannerLabel} priority={priority} src={banner} />
			<div className="space-y-1 p-3">
				<p className="line-clamp-2 text-sm font-medium group-hover:underline">
					<Highlight text={title} words={words} />
				</p>
				{snippet ? (
					<p className="text-muted-foreground line-clamp-3 text-xs">
						<Highlight text={snippet} words={words} />
					</p>
				) : null}
				<div className="text-muted-foreground flex items-center gap-1.5 text-xs">
					<span>{fmtDate(date)}</span>
					{pinned ? <Badge variant="outline">Pinned</Badge> : null}
					{draft ? <Badge variant="secondary">Draft</Badge> : null}
				</div>
			</div>
		</Link>
	);
}

export function BlogGrid({
	items,
	words = [],
}: {
	items: BlogCard[];
	words?: readonly string[];
}) {
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{items.map((b, index) => (
				<CardShell
					banner={b.banner}
					bannerLabel="Blog"
					date={b.publishedAt}
					draft={!b.visible}
					href={blogHref(b.id)}
					key={b.id}
					pinned={b.pinned}
					priority={index < FIRST_ROW}
					snippet={b.snippet}
					title={b.title}
					words={words}
				/>
			))}
		</div>
	);
}

export function PatchGrid({
	items,
	words = [],
}: {
	items: PatchCard[];
	words?: readonly string[];
}) {
	return (
		<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
			{items.map((p, index) => (
				<CardShell
					banner={p.banner}
					bannerLabel={`Patch ${p.number}`}
					date={p.publishedAt}
					draft={!p.visible}
					href={patchHref(p.number)}
					key={p.id}
					pinned={p.pinned}
					priority={index < FIRST_ROW}
					snippet={p.snippet}
					title={`Patch ${p.number}${p.title ? ` (${p.title})` : ""}`}
					words={words}
				/>
			))}
		</div>
	);
}
