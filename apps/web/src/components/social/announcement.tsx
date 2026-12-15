import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { PlayerLink } from "@/components/social/profile-hover";
import { formatNumber } from "@/lib/format";
import { AnnouncementArt } from "./announcement-art";
import {
	type AnnouncementStyle,
	headline,
	type Progress,
	splitSubtitle,
} from "./announcement-kinds";
import { AuthorAvatar } from "./author";
import { SystemIcon } from "./system-icon";
import type { FeedPost } from "./types";

const count = (n: number) => formatNumber(n);

/** The big line and the small one, picked from the server's headline. */
function lines(style: AnnouncementStyle, title: string, text: string) {
	const named = style.big === "subtitle" && text.length > 0;
	if (named) {
		return { big: text, lead: style.lead ? title : "", sub: "" };
	}
	return { big: title, lead: "", sub: style.lead ? text : "" };
}

function Meter({ progress }: { progress: Progress }) {
	const done = count(progress.done);
	const total = count(progress.total);
	return (
		<div className="ann-meter">
			<div
				aria-label={`${done} of ${total}`}
				aria-valuemax={progress.total}
				aria-valuemin={0}
				aria-valuenow={progress.done}
				className="ann-meter-track"
				role="progressbar"
			>
				<span
					className="ann-meter-fill"
					style={{ "--ann-fill": `${progress.percent}%` } as CSSProperties}
				/>
			</div>
			<p className="ann-meter-text">
				<span>
					{done} of {total}
				</span>
				<span>{progress.percent}%</span>
			</p>
		</div>
	);
}

function Mark({
	post,
	tier,
}: {
	post: FeedPost;
	tier: AnnouncementStyle["tier"];
}) {
	const { author, event } = post;
	if (!event) {
		return null;
	}
	if (!author) {
		return (
			<span aria-hidden="true" className="ann-badge">
				<SystemIcon name={event.icon} />
			</span>
		);
	}
	return (
		<span className="ann-who">
			<PlayerLink
				aria-label={author.name}
				className="ann-author"
				steamId={author.steamId}
			>
				<AuthorAvatar author={author} size={tier === "strip" ? "lg" : "sm"} />
			</PlayerLink>
			<span aria-hidden="true" className="ann-badge ann-badge-mini">
				<SystemIcon name={event.icon} />
			</span>
		</span>
	);
}

/**
 * A system post as an announcement, not as a post: a banner in the colours
 * and with the picture of its kind (a slim strip for the kinds that come many
 * times a day). The whole banner is one link, the headline; the button on it
 * is for the eye only. Likes, replies and the menu stay under it, in
 * PostCard.
 */
export function AnnouncementBanner({
	post,
	style,
}: {
	post: FeedPost;
	style: AnnouncementStyle;
}) {
	const { event } = post;
	if (!event) {
		return null;
	}
	const parts = splitSubtitle(event.subtitle);
	const { big, lead, sub } = lines(style, headline(event.title), parts.text);
	const picture = style.theme === "news" || style.theme === "patch";
	const banner = picture && event.banner ? event.banner : null;

	return (
		<div
			className="ann"
			data-picture={banner ? "" : undefined}
			data-theme={style.theme}
			data-tier={style.tier}
		>
			{banner ? (
				<div
					aria-hidden="true"
					className="ann-picture"
					style={{ backgroundImage: `url(${JSON.stringify(banner)})` }}
				/>
			) : (
				<div aria-hidden="true" className="ann-art">
					<AnnouncementArt theme={style.theme} />
				</div>
			)}
			<div className="ann-copy">
				<p className="ann-label">
					<Mark post={post} tier={style.tier} />
					<span className="ann-label-text">{style.label}</span>
				</p>
				{lead ? <p className="ann-lead">{lead}</p> : null}
				<p className="ann-title">
					<Link className="ann-link" href={event.href as Route}>
						{big}
					</Link>
				</p>
				{sub ? <p className="ann-sub">{sub}</p> : null}
				{parts.progress ? <Meter progress={parts.progress} /> : null}
				{parts.note ? <p className="ann-sub">{parts.note}</p> : null}
				<span aria-hidden="true" className="ann-action">
					{style.action}
					<ArrowRightIcon />
				</span>
			</div>
		</div>
	);
}
