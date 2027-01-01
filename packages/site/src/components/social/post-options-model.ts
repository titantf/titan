// Post options (#788) that composers need before the options panel loads:
// the settings shape and its default. The panel itself (post-options.tsx)
// loads on demand.
import {
	REPLY_AUDIENCES,
	type ReplyAudience,
} from "@hype/contracts/social-limits";

export interface ReplySettings {
	/** Others may react to the post and its comments (#6345). */
	allowReactions: boolean;
	approveReplies: boolean;
	replyAudience: ReplyAudience;
}

export const DEFAULT_REPLY_SETTINGS: ReplySettings = {
	allowReactions: false,
	approveReplies: false,
	replyAudience: "anyone",
};

const REPLY_CHOICE: Record<Exclude<ReplyAudience, "guild">, string> = {
	anyone: "Anyone",
	followers: "Your followers",
	following: "Profiles you follow",
	friends: "Friends",
	mentioned: "Profiles you mention",
};

/**
 * Who may reply to and quote a post, as its author picks it. The guild
 * (#1752) goes by its name and is there for its members only; a post that
 * has it from before its author left still shows what is picked.
 */
export const replyChoices = (
	guild: string | null,
	picked: ReplyAudience
): { label: string; value: ReplyAudience }[] =>
	REPLY_AUDIENCES.flatMap<{ label: string; value: ReplyAudience }>((value) => {
		if (value !== "guild") {
			return [{ label: REPLY_CHOICE[value], value }];
		}
		if (guild) {
			return [{ label: `${guild} members`, value }];
		}
		return picked === "guild" ? [{ label: "Guild members", value }] : [];
	});

/** Who reads the post: shown only where the writer has a choice. */
export interface AudienceChoice<T extends string> {
	onChange: (next: T) => void;
	options: readonly { label: string; value: T }[];
	value: T;
}
