// What the reader of an activity post may do with it.
import { takesAwards } from "./award-counts";
import { canHighlight } from "./highlight-rules";
import type { PostLean } from "./post-fields";
import type { Viewer } from "./viewer";

export function permissionsFor(
	p: PostLean,
	ctx: { moderator: boolean; viewer: Viewer | null },
	visible: boolean
) {
	const isOwner = Boolean(
		ctx.viewer && p.authorId && String(p.authorId) === ctx.viewer.id
	);
	// Players clean up their own guestbook (#1552).
	const inTheirs = Boolean(
		ctx.viewer && p.guestbookOfId && String(p.guestbookOfId) === ctx.viewer.id
	);
	// The row of a page's comments (#1636) is nobody's post.
	const isPost = p.kind !== "page";
	return {
		canAward: takesAwards(p) && Boolean(ctx.viewer) && !isOwner,
		canDelete: visible && isPost && (isOwner || inTheirs || ctx.moderator),
		canEdit: visible && isOwner && p.kind === "user",
		canHighlight: isOwner && canHighlight(p),
		canModerate: ctx.moderator,
		// Legacy: owners can't report their own posts; daily raid posts can't be
		// reported. A news post has nobody to report: players mute the bot.
		canReport:
			Boolean(ctx.viewer) &&
			!isOwner &&
			isPost &&
			p.kind !== "daily_raid" &&
			p.kind !== "news",
	};
}
