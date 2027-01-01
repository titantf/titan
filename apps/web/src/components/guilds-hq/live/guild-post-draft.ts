import {
	DEFAULT_REPLY_SETTINGS,
	type ReplySettings,
} from "@/components/social/post-options-model";

export type Audience = "everyone" | "guild";

export interface GuildPostDraft {
	audience: Audience;
	content: string;
	settings: ReplySettings;
}

/** An empty box. */
export const NO_GUILD_POST: GuildPostDraft = {
	audience: "guild",
	content: "",
	settings: DEFAULT_REPLY_SETTINGS,
};

/** What the tab keeps of a post being written: its choices go with its text. */
export const keptGuildPost = (draft: GuildPostDraft): GuildPostDraft =>
	draft.content ? draft : NO_GUILD_POST;

/** Puts a draft in the box: its text and every choice made with it. */
export const fillGuildPost = (
	draft: GuildPostDraft,
	box: {
		setAudience: (audience: Audience) => void;
		setContent: (content: string) => void;
		setSettings: (settings: ReplySettings) => void;
	}
) => {
	box.setAudience(draft.audience);
	box.setContent(draft.content);
	// A post kept from before #6345 does not say whether it takes reactions.
	box.setSettings({ ...DEFAULT_REPLY_SETTINGS, ...draft.settings });
};
