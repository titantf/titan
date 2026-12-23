import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { OpenSection } from "@/components/core/open-section";

import { type Chapter, type ChapterStatus, STATUS_LABEL } from "./legends-data";
import { LegendsSnow } from "./legends-snow";

/** The status chip and the line next to it: whether it is live, and where. */
function StatusLine({
	status,
	statusNote,
}: {
	status: ChapterStatus;
	statusNote: string;
}) {
	return (
		<p className="rotl-status" data-status={status}>
			<span className="rotl-status-chip">{STATUS_LABEL[status]}</span>
			<span className="rotl-status-note">{statusNote}</span>
		</p>
	);
}

/**
 * One chapter of the update as a full-width band: a huge numeral behind the
 * copy, a status chip that says honestly whether it is live, and a big stage
 * for the chapter's poster (legends-art.tsx). Bands take turns
 * putting the stage left and right on wide screens; on phones the stage
 * comes first, like a comic panel above its caption.
 */
export function LegendsChapter({
	chapter: c,
	flip,
	scene,
}: {
	chapter: Chapter;
	flip: boolean;
	scene: ReactNode;
}) {
	return (
		<section
			aria-labelledby={`rotl-${c.id}-title`}
			className={`rotl-band rotl-band--${c.tone}`}
			data-chapter={c.id}
			data-flip={flip ? "" : undefined}
			id={c.id}
		>
			<span aria-hidden="true" className="rotl-band-numeral">
				{c.numeral}
			</span>
			<div className="rotl-band-inner">
				<div className="rotl-stage">{scene}</div>
				<div className="rotl-band-copy">
					<p className="rotl-chapter-kicker">
						<span className="rotl-numeral">{c.numeral}</span> {c.kicker}
					</p>
					<h2 className="rotl-band-title" id={`rotl-${c.id}-title`}>
						{c.title}
					</h2>
					{c.whileClosed ? (
						<OpenSection
							fallback={<StatusLine {...c.whileClosed} />}
							href={c.whileClosed.href}
						>
							<StatusLine status={c.status} statusNote={c.statusNote} />
						</OpenSection>
					) : (
						<StatusLine status={c.status} statusNote={c.statusNote} />
					)}
					<p className="rotl-band-body">{c.body}</p>
					<ul className="rotl-points">
						{c.points.map((p) => (
							<li key={p}>{p}</li>
						))}
					</ul>
					{c.id === "winter" ? <LegendsSnow /> : null}
					<OpenSection href={c.cta.href}>
						<Link className="rotl-text-link" href={c.cta.href as Route}>
							{c.cta.label}
							<ArrowRightIcon aria-hidden="true" className="size-4" />
						</Link>
					</OpenSection>
				</div>
			</div>
		</section>
	);
}
