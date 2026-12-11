/* biome-ignore-all lint/performance/noImgElement: painted art at fixed sizes, no image service needed */
// Building blocks of the TITAN 2.0 update page (app/(update)/titan-2): a
// numbered part with its chapter's title, kicker and status sticker, the
// 2017 trailer's title cards, and painted art.
import type { ReactNode } from "react";
import { SeasonalSeparator } from "@/components/holiday/seasonal-separator";
import type { Chapter, Status } from "./titan2-data";
import { CHAPTERS, STATUS_LABEL } from "./titan2-data";

const CH = Object.fromEntries(CHAPTERS.map((c) => [c.id, c])) as Record<
	string,
	Chapter
>;

function Marked({ mark, text }: { mark: string; text: string }) {
	const at = text.indexOf(mark);
	if (at < 0) {
		return <>{text}</>;
	}
	return (
		<>
			{text.slice(0, at)}
			<mark className="t2-mark">{mark}</mark>
			{text.slice(at + mark.length)}
		</>
	);
}

export function Sticker({ status }: { status: Status }) {
	return (
		<span className="t2-sticker" data-status={status}>
			{STATUS_LABEL[status]}
		</span>
	);
}

export function Part({
	id,
	number,
	kicker,
	children,
}: {
	id: string;
	number: number;
	kicker: string;
	children: ReactNode;
}) {
	const c = CH[id];
	if (!c) {
		return null;
	}
	return (
		<section
			aria-labelledby={`${id}-title`}
			className="t2-part"
			data-promise={c.promise}
			data-world={c.world}
			id={id}
		>
			<div className="t2-part__inner">
				<header className="t2-part__head">
					<p className="t2-part__number">
						Part {number}
						{c.promise ? (
							<span className="t2-part__promised">Promised in 2017</span>
						) : null}
					</p>
					<h2 id={`${id}-title`}>
						<Marked mark={c.mark} text={c.title} />
					</h2>
					<p className="t2-part__kicker">{kicker}</p>
					<Sticker status={c.status} />
				</header>
				{children}
			</div>
		</section>
	);
}

/** A title card from the 2017 trailer, between the parts. */
export function TitleCard({ n, children }: { n: number; children: ReactNode }) {
	return (
		<aside aria-label="From the 2017 trailer" className="t2-card">
			{/* Christmas only: fairy lights on the card's top edge */}
			<SeasonalSeparator edge="top" />
			<div className="t2-card__frame">
				<p className="t2-card__src">TITAN 2.0 trailer, 2017 · card {n}</p>
				<p className="t2-card__text">{children}</p>
			</div>
		</aside>
	);
}

export function Art({
	src,
	alt,
	tilt,
	caption,
}: {
	src: string;
	alt: string;
	tilt?: "l" | "r";
	caption?: string;
}) {
	return (
		<figure className="t2-art" data-tilt={tilt}>
			<img alt={alt} height={720} loading="lazy" src={src} width={1280} />
			{caption ? <figcaption>{caption}</figcaption> : null}
		</figure>
	);
}
