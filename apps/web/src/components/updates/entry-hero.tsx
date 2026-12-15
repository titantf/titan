import { linkTargetProps, opensNewTab } from "@hype/contracts/own-site";
import type { UpdateEntry } from "@hype/contracts/updates";
import { UPDATE_SOURCE_LABELS } from "@hype/contracts/updates-limits";
import { ArrowRightIcon, ArrowUpRightIcon } from "lucide-react";

import { DetailHero } from "@/components/site/detail-hero";
import { formatDayUtc } from "@/lib/format";

import { kindClass, MajorBadge, TypeChip } from "./update-card";

/** Words a minute for the reading time of a long body. */
const READ_WPM = 230;
/** Bodies shorter than this many minutes show no reading time. */
const READ_MIN = 3;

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

/**
 * Date, edit date, author (when the source names one), source (with the link
 * to the original) and reading time.
 */
function HeroMeta({ entry }: { entry: UpdateEntry }) {
	const minutes = readMinutes(entry.body?.html ?? entry.refHtml);
	const { source } = entry;
	const external = source.kind === "steam" || source.kind === "legacy";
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
			<span aria-hidden className="text-muted-foreground">
				·
			</span>
			{external ? (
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
			) : (
				<span className="text-muted-foreground">
					{UPDATE_SOURCE_LABELS[source.kind]}
				</span>
			)}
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
 * The top of an entry: the shared detail hero in its kind's colour. A Major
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
			art={cover && !inBody ? cover.url : null}
			chips={
				<>
					{entry.major ? <MajorBadge /> : null}
					<TypeChip type={entry.type} />
				</>
			}
			major={entry.major}
			meta={<HeroMeta entry={entry} />}
			summary={entry.major ? entry.summary : null}
			title={entry.title}
		/>
	);
}
