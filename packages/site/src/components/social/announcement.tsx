import { plainPlayerName, plainText } from "@hype/contracts/colour-codes";
import { qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { itemLabel } from "@/components/items/item-words";
import { PlayerLink } from "@/components/social/profile-hover";
import { bannerBackground } from "@/lib/banner-background";
import { formatNumber } from "@/lib/format";
import { AnnouncementArt } from "./announcement-art";
import {
	type AnnouncementStyle,
	headline,
	type Progress,
	splitSubtitle,
} from "./announcement-kinds";
import { AuthorAvatar } from "./author";
import { HeadlineText } from "./headline-text";
import { ItemLink, MoreItems, moreItems } from "./post-items";
import { TradeCards } from "./post-trades";
import { SystemIcon } from "./system-icon";
import type { FeedPost, SystemEvent } from "./types";

const count = (n: number) => formatNumber(n);

/** The item a post is about: the server sends the best one first. */
const bestItem = (event: SystemEvent) => event.items?.list[0];

/** Width of the item's picture, about, in CSS pixels (announce-items.css). */
const ITEM_SIZE = { banner: 144, strip: 52 } as const;
/** The widest a banner is, on the home page and on a profile. */
const BANNER_WIDTH = 724;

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
	const pictured = Boolean(bestItem(event));
	if (!author) {
		// On a strip the item stands where the kind's mark would.
		return pictured && tier === "strip" ? null : (
			<span aria-hidden="true" className="ann-badge">
				<SystemIcon name={event.icon} />
			</span>
		);
	}
	return (
		<span className="ann-who">
			<PlayerLink
				aria-label={plainPlayerName(author.name)}
				className="ann-author"
				steamId={author.steamId}
			>
				<AuthorAvatar author={author} size={tier === "strip" ? "lg" : "sm"} />
			</PlayerLink>
			{pictured ? null : (
				<span aria-hidden="true" className="ann-badge ann-badge-mini">
					<SystemIcon name={event.icon} />
				</span>
			)}
		</span>
	);
}

/** What a banner shows behind its words, unless its item is the picture. */
function Picture({
	banner,
	event,
	theme,
}: {
	banner: string | null;
	event: SystemEvent;
	theme: AnnouncementStyle["theme"];
}) {
	if (banner) {
		const picture = bannerBackground(banner, BANNER_WIDTH);
		return (
			<div
				aria-hidden="true"
				className={cn("ann-picture", picture.className)}
				style={picture.style}
			/>
		);
	}
	return bestItem(event) ? null : (
		<div aria-hidden="true" className="ann-art">
			<AnnouncementArt theme={theme} />
		</div>
	);
}

/** Whether the line names more items than the best one ("Pan, Hat and 2 more"). */
function namesItems(text: string, event: SystemEvent): boolean {
	const said = plainText(text);
	return (event.items?.list.slice(1) ?? []).some(({ name }) => {
		const plain = plainText(name).trim();
		return plain !== "" && said.includes(plain);
	});
}

/** The small line under the headline, with the count of the other items. */
function SmallLine({
	event,
	kind,
	text,
}: {
	event: SystemEvent;
	kind: string;
	text: string;
}) {
	const item = bestItem(event);
	// "Kept 2 rare weapons" does not say which: the best one's name does.
	const words = text || (item && !event.subtitle ? itemLabel(item) : "");
	return words || moreItems(event) > 0 ? (
		<div className="ann-sub">
			<HeadlineText kind={kind}>{words}</HeadlineText>{" "}
			<MoreItems event={event} named={namesItems(text, event)} />
		</div>
	) : null;
}

/**
 * A system post as an announcement, not as a post: a banner in the colours
 * and with the picture of its kind (a slim strip for the kinds that come many
 * times a day). The whole banner is one link, the headline; the button on it
 * is for the eye only. A post about items (#1708) shows the best of them in
 * its rarity frame as the picture, on a ground of that rarity. Likes, replies
 * and the menu stay under it, in PostCard.
 */
export function AnnouncementBanner({
	post,
	style,
}: {
	post: FeedPost;
	style: AnnouncementStyle;
}) {
	const { author, event } = post;
	if (!event) {
		return null;
	}
	const parts = splitSubtitle(post.kind, event.subtitle);
	const { big, lead, sub } = lines(style, headline(event.title), parts.text);
	const banner = style.tier === "banner" && event.banner ? event.banner : null;
	const item = bestItem(event);
	const trades = event.trades ?? [];
	// Nothing to open: the board has no more to say than the cards do.
	const isOver = trades.length > 0 && trades.every(({ closed }) => closed);

	return (
		<div
			className="ann"
			data-item={item ? "" : undefined}
			data-no-author={author ? undefined : ""}
			data-picture={banner ? "" : undefined}
			data-theme={style.theme}
			data-tier={style.tier}
			style={
				item
					? ({ "--q": qualityColor(item.quality) } as CSSProperties)
					: undefined
			}
		>
			<Picture banner={banner} event={event} theme={style.theme} />
			<div className="ann-copy">
				<p className="ann-label">
					<Mark post={post} tier={style.tier} />
					<span className="ann-label-text">
						{isOver ? "Trade closed" : style.label}
					</span>
				</p>
				{lead ? (
					<p className="ann-lead">
						<HeadlineText kind={post.kind}>{lead}</HeadlineText>
					</p>
				) : null}
				<p className="ann-title">
					<Link
						className="ann-link"
						href={event.href as Route}
						prefetch={false}
					>
						<HeadlineText kind={post.kind}>{big}</HeadlineText>
					</Link>
				</p>
				<SmallLine event={event} kind={post.kind} text={sub} />
				{parts.progress ? <Meter progress={parts.progress} /> : null}
				{parts.note ? <p className="ann-sub">{parts.note}</p> : null}
				{isOver ? null : (
					<span aria-hidden="true" className="ann-action">
						{style.action}
						<ArrowRightIcon />
					</span>
				)}
				{item ? (
					<div className="ann-item">
						<ItemLink item={item} size={ITEM_SIZE[style.tier]} />
					</div>
				) : null}
			</div>
			{trades.length > 0 ? <TradeCards trades={trades} /> : null}
		</div>
	);
}
