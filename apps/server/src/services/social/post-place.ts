// Where a new activity post is written and what goes with it. Moved out of
// ./posts.
import type { ReplyOptions } from "@hype/contracts/social";
import type { mongoose } from "@hype/db";
import type { PollInput } from "../forum/poll-store";

type ObjectIdT = mongoose.Types.ObjectId;

/** The guild page a post is written on (the caller checked the membership). */
export interface PostOnGuild {
	guildId: ObjectIdT;
	/** Only its members may read it. */
	only: boolean;
}

/** The guestbook a post is written in (#1552; the caller checked the profile). */
export interface PostInGuestbook {
	/** Whose guestbook. */
	guestbookOfId: ObjectIdT;
	/** The profile is private: only its owner and staff read it. */
	only: boolean;
}

/**
 * Who may reply, whether replies wait for approval (#788) and whether people
 * may react (#6345); `linkCard`
 * false: the author removed the link preview (#237); `poll`: the one under
 * its text (#354); `quotedPostId`: the post it quotes (#789).
 */
export type NewPostOptions = ReplyOptions & {
	linkCard?: boolean;
	poll?: PollInput | null;
	quotedPostId?: string;
};

/** The fields of the row that say where it was written. */
export function placeOf(on: PostOnGuild | PostInGuestbook | undefined) {
	if (!on) {
		return {};
	}
	return "guildId" in on
		? { guildId: on.guildId, ...(on.only ? { guildOnly: true } : {}) }
		: { guestbookOfId: on.guestbookOfId };
}
