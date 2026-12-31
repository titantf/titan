import { linkTargetProps, opensNewTab } from "@hype/contracts/own-site";
import type { UpdateEntry } from "@hype/contracts/updates";
import {
	UPDATE_SOURCE_LABELS,
	type UpdateSourceKind,
} from "@hype/contracts/updates-limits";
import { ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";

import { DetailHero } from "@/components/site/detail-hero";
import { bannerSrc } from "@/lib/art-src";
import { formatDayUtc } from "@/lib/format";

import { kindClass, LabelChip, MajorBadge } from "./update-card";
import "@/updates.css";
import "@/updates-entry.css";

/** Words a minute for the reading time of a long body. */
const READ_WPM = 230;
/** Bodies shorter than this many minutes show no reading time. */
const READ_MIN = 3;

/** Pixels across the cover, which lies under a scrim of the page's colour. */
const COVER_PX = 1024;

const SPACES = /\s+/;

/** Reading time of an entry's own text, when it is long enough to matter. */
function readMinutes(html: string | null | undefined): number | null {
	if (!html) {
		return null;
	}
	const words = html
		.replace(/<[^>]+>/g, " ")
		.split(SPACES)
		.filter(Boolean).length;
	const minutes = Math.round(words / READ_WPM);
	return minutes >= READ_MIN ? minutes : null;
}

/** Sources with an original elsewhere; any other update was written here. */
const LINKED_SOURCES: ReadonlySet<UpdateSourceKind> = new Set([
	"github",
	"legacy",
	"steam",
]);

/**
 * Date, edit date, author (when the source names one), the link to the
 * original when it is elsewhere, and reading time.
 */
function HeroMeta({ entry }: { entry: UpdateEntry }) {
	const minutes = readMinutes(entry.body?.html ?? entry.refHtml);
	const { source } = entry;
	return (
		<p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
			<time className="upd-hero-date font-semibold" dateTime={entry.date}>
				{formatDayUtc(entry.date)}
			</time>
			{entry.editedAt ? (
				<span className="text-muted-foreground">
					(edited{" "}
					<time dateTime={entry.editedAt}>{formatDayUtc(entry.editedAt)}</time>)
				</span>
			) : null}
			{entry.author ? (
				<>
					<span aria-hidden className="text-muted-foreground">
						·
					</span>
					<span className="text-muted-foreground">
						by{" "}
						<span className="font-semibold text-foreground">
							{entry.author}
						</span>
					</span>
				</>
			) : null}
			{LINKED_SOURCES.has(source.kind) ? (
				<>
					<span aria-hidden className="text-muted-foreground">
						·
					</span>
					<a
						className="inline-flex items-center gap-0.5 font-medium underline underline-offset-4"
						href={source.url}
						{...linkTargetProps(source.url)}
					>
						{UPDATE_SOURCE_LABELS[source.kind]}
						{opensNewTab(source.url) ? (
							<ArrowUpRightIcon aria-hidden className="size-3.5" />
						) : (
							<ArrowRightIcon aria-hidden className="size-3.5" />
						)}
					</a>
				</>
			) : null}
			{minutes ? (
				<>
					<span aria-hidden className="text-muted-foreground">
						·
					</span>
					<span className="text-muted-foreground">{minutes} min read</span>
				</>
			) : null}
		</p>
	);
}

/**
 * The top of an entry: the shared detail hero in its colour. A Major
 * entry gets the large one, with the summary and a faint stripe on the
 * wash. The cover fills the hero unless the body shows it already (a Steam
 * post's cover is its first picture).
 */
export function EntryHero({ entry }: { entry: UpdateEntry }) {
	const { cover } = entry;
	const inBody =
		!entry.major && cover ? entry.body?.html.includes(cover.url) : false;
	return (
		<DetailHero
			accentClass={kindClass(entry.type)}
			art={cover && !inBody ? bannerSrc(cover.url, COVER_PX) : null}
			chips={
				<>
					{entry.major ? <MajorBadge /> : null}
					<LabelChip type={entry.type} />
				</>
			}
			major={entry.major}
			meta={<HeroMeta entry={entry} />}
			summary={entry.major ? entry.summary : null}
			title={entry.title}
		/>
	);
}
