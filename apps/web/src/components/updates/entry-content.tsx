import { linkTargetProps, opensNewTab } from "@hype/contracts/own-site";
import type { UpdateEntry, UpdateNeighbour } from "@hype/contracts/updates";
import { Button } from "@hype/ui/components/button";
import {
	ArrowRightIcon,
	ArrowUpRightIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { Prose } from "@/components/site/prose";
import { formatDayUtc } from "@/lib/format";

/** Steam emoticons sit in the line at text height, not as block pictures. */
const EMOTE_CLASSES =
	"[&_img.emote]:my-0 [&_img.emote]:inline-block [&_img.emote]:h-[1.4em] [&_img.emote]:w-auto [&_img.emote]:rounded-none [&_img.emote]:align-text-bottom";

/** A body with at least this many sections gets a contents list. */
const CONTENTS_MIN = 3;

type Ref = NonNullable<UpdateEntry["ref"]>;

/** The button text that opens a referenced record's own page. */
const OPEN_LABEL: Record<Ref["kind"], (ref: Ref) => string> = {
	advent: () => "Open the Advent calendar",
	blog: () => "Open the blog post",
	calendar: () => "Open the calendar post",
	event: () => "Open the event",
	page: (ref) => `Open ${ref.title}`,
	patch: () => "Open the patch notes",
	"secret-santa": () => "Open Secret Santa",
};

export interface EntryHeading {
	id: string;
	text: string;
}

const ENTITIES: Record<string, string> = {
	"&#39;": "'",
	"&amp;": "&",
	"&gt;": ">",
	"&lt;": "<",
	"&nbsp;": " ",
	"&quot;": '"',
};

/** The plain text of a heading's HTML (tags dropped, common entities read). */
const headingText = (html: string) =>
	html
		.replace(/<[^>]+>/g, "")
		.replace(/&(?:#39|amp|gt|lt|nbsp|quot);/g, (m) => ENTITIES[m] ?? m)
		.replace(/\s+/g, " ")
		.trim();

const TRAILING_DASH = /-$/;

/** `[a-z0-9-]` id of a heading, unique on the page by its place. */
const headingId = (text: string, index: number) =>
	`s${index + 1}-${text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 48)}`.replace(TRAILING_DASH, "");

const YT_EMBED =
	/^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]{1,64})$/;
const VIMEO_EMBED = /^https:\/\/player\.vimeo\.com\/video\/(\d{1,20})$/;

/** A video embed in the body (with its `.embed` box when it has one). */
const EMBED_RE =
	/(?:<div class="embed">\s*)?<iframe\b[^>]*?\bsrc="([^"]+)"[^>]*>\s*<\/iframe>(?:\s*<\/div>)?/g;
const AMP_RE = /&amp;/g;

interface VideoLink {
	host: string;
	thumb: string | null;
	url: string;
}

/** Where a refused embed plays instead: the video's own page on its host. */
function videoLink(embedUrl: string): VideoLink | null {
	const yt = embedUrl.match(YT_EMBED)?.[1];
	if (yt) {
		return {
			host: "YouTube",
			thumb: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`,
			url: `https://www.youtube.com/watch?v=${yt}`,
		};
	}
	const vimeo = embedUrl.match(VIMEO_EMBED)?.[1];
	if (vimeo) {
		return { host: "Vimeo", thumb: null, url: `https://vimeo.com/${vimeo}` };
	}
	return null;
}

const PLAY_SVG =
	'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
const ARROW_SVG =
	'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg>';

/**
 * A link card in place of a player the host would only fill with "Video
 * unavailable". Every value in it comes from the two patterns above (ids of
 * word characters, dashes and digits), so it needs no further escaping.
 */
function videoCard(link: VideoLink): string {
	const thumb = link.thumb
		? ` style="--upd-thumb:url('${link.thumb}')" data-thumb=""`
		: "";
	return `<a class="upd-video-card not-prose" href="${link.url}" rel="noopener noreferrer" target="_blank"${thumb}><span class="upd-video-thumb"><span class="upd-video-play">${PLAY_SVG}</span></span><span class="upd-video-text"><span class="upd-video-title">Watch on ${link.host} ${ARROW_SVG}</span><span class="upd-video-note">This video doesn't play on titan.tf. It opens on ${link.host}.</span></span></a>`;
}

/** The body with each video its host would not let us embed as a link card. */
function withVideoCards(html: string, videos: UpdateEntry["videos"]): string {
	const refused = new Set(videos.filter((v) => !v.canEmbed).map((v) => v.url));
	if (refused.size === 0) {
		return html;
	}
	return html.replace(EMBED_RE, (whole, src: string) => {
		const url = src.replace(AMP_RE, "&");
		const link = refused.has(url) ? videoLink(url) : null;
		return link ? videoCard(link) : whole;
	});
}

/**
 * The entry's HTML (its own body, else the referenced record's content) with
 * an id on every section heading, and the list of those headings for the
 * contents. The ids are made here from the heading text, so they add nothing
 * the sanitizer did not allow. Videos the host refused to embed become link
 * cards.
 */
export function entryContents(entry: UpdateEntry): {
	headings: EntryHeading[];
	html: string | null;
} {
	const source = entry.body?.html ?? entry.refHtml;
	if (!source) {
		return { headings: [], html: null };
	}
	const headings: EntryHeading[] = [];
	const html = withVideoCards(source, entry.videos).replace(
		/<h2(\s[^>]*)?>([\s\S]*?)<\/h2>/g,
		(whole, attrs: string | undefined, inner: string) => {
			const text = headingText(inner);
			if (!text || attrs?.includes("id=")) {
				return whole;
			}
			const id = headingId(text, headings.length);
			headings.push({ id, text });
			return `<h2${attrs ?? ""} id="${id}">${inner}</h2>`;
		}
	);
	return {
		headings: headings.length >= CONTENTS_MIN ? headings : [],
		html,
	};
}

/** The sections of a long body, as links down the page. */
function ContentsList({ headings }: { headings: readonly EntryHeading[] }) {
	return (
		<ol className="space-y-0.5">
			{headings.map((h) => (
				<li key={h.id}>
					<a className="upd-toc-link" href={`#${h.id}`}>
						{h.text}
					</a>
				</li>
			))}
		</ol>
	);
}

/** Contents beside the body on wide screens. */
export function EntryContentsRail({
	headings,
}: {
	headings: readonly EntryHeading[];
}) {
	return (
		<nav aria-label="Contents" className="sticky top-20 space-y-2">
			<p className="px-2.5 font-medium text-muted-foreground text-xs">
				Contents
			</p>
			<div className="max-h-[calc(100vh-8rem)] overflow-y-auto">
				<ContentsList headings={headings} />
			</div>
		</nav>
	);
}

/** Contents folded above the body on a phone. */
export function EntryContentsFold({
	headings,
}: {
	headings: readonly EntryHeading[];
}) {
	return (
		<details className="group rounded-xl bg-card lg:hidden">
			<summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-medium text-sm [&::-webkit-details-marker]:hidden">
				<span>
					Contents{" "}
					<span className="font-normal text-muted-foreground">
						{headings.length} sections
					</span>
				</span>
				<ChevronRightIcon
					aria-hidden
					className="size-4 transition-transform group-open:rotate-90"
				/>
			</summary>
			<nav aria-label="Contents" className="px-1.5 pb-2">
				<ContentsList headings={headings} />
			</nav>
		</details>
	);
}

/**
 * The entry's text: its own body (Steam and old site posts), or the content
 * of the record it points at, read live from that record. Pages with no text
 * of their own (Advent, Secret Santa, Return of the Legends) show the summary
 * and the way to the page.
 */
export function EntryContent({
	entry,
	html,
}: {
	entry: UpdateEntry;
	/** From `entryContents`: the body with its section ids. */
	html: string | null;
}) {
	const { ref } = entry;
	return (
		<div className="space-y-6">
			{html ? (
				<Prose
					className={`upd-body text-[15px] sm:text-base ${EMOTE_CLASSES}`}
					html={html}
					size="base"
				/>
			) : (
				<p className="text-base">{entry.summary}</p>
			)}
			{ref ? (
				<Button
					nativeButton={false}
					render={<Link href={ref.path as Route} />}
					variant={html ? "secondary" : "default"}
				>
					{OPEN_LABEL[ref.kind](ref)} <ArrowRightIcon />
				</Button>
			) : null}
		</div>
	);
}

/** Where the entry came from, with the link to the original. */
export function EntrySource({ entry }: { entry: UpdateEntry }) {
	const { source } = entry;
	if (source.kind === "steam" || source.kind === "legacy") {
		const where =
			source.kind === "steam"
				? "the titan.tf Steam group"
				: "the old titan.tf site";
		return (
			<div className="flex flex-col gap-3 rounded-xl bg-card px-4 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between">
				<p className="text-muted-foreground">
					First posted on {where} on{" "}
					<time dateTime={entry.date}>{formatDayUtc(entry.date)}</time>.
				</p>
				<Button
					className="self-start sm:self-auto"
					nativeButton={false}
					render={<a href={source.url} {...linkTargetProps(source.url)} />}
					size="sm"
					variant="secondary"
				>
					{source.kind === "steam" ? "View on Steam" : "Open the original"}
					{opensNewTab(source.url) ? (
						<ArrowUpRightIcon aria-hidden />
					) : (
						<ArrowRightIcon aria-hidden />
					)}
				</Button>
			</div>
		);
	}
	return null;
}

function NeighbourLink({
	item,
	side,
}: {
	item: UpdateNeighbour;
	side: "newer" | "older";
}) {
	const older = side === "older";
	const label = older ? "Older" : "Newer";
	return (
		<Button
			aria-label={`${label}: ${item.title}`}
			nativeButton={false}
			render={<Link href={item.href as Route} rel={older ? "prev" : "next"} />}
			size="sm"
			title={item.title}
			variant="ghost"
		>
			{older ? <ChevronLeftIcon aria-hidden /> : null}
			{label}
			{older ? null : <ChevronRightIcon aria-hidden />}
		</Button>
	);
}

/** The older and the newer entry on the timeline: a plain pair of buttons. */
export function EntryNeighbours({ entry }: { entry: UpdateEntry }) {
	if (!(entry.prev || entry.next)) {
		return null;
	}
	return (
		<nav
			aria-label="Older and newer updates"
			className="flex items-center justify-between gap-3"
		>
			{entry.prev ? <NeighbourLink item={entry.prev} side="older" /> : <span />}
			{entry.next ? <NeighbourLink item={entry.next} side="newer" /> : null}
		</nav>
	);
}
