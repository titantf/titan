// The bells about the messages of a guild or group chat: their types and the
// page they open. Apart from ./bells, so ./guild-hooks can name them without
// the services that ring them.
import type { GroupChatKind, mongoose } from "@hype/db";

export const GROUP_MESSAGE_NOTICE = "social.group_message";
export const GROUP_MENTION_NOTICE = "social.group_mention";

/** Every guild chat has one address: the chat of the guild a player is in. */
export const chatHref = (chat: {
	_id: mongoose.Types.ObjectId;
	kind: GroupChatKind;
}): string =>
	chat.kind === "guild" ? "/messages/guild" : `/messages/group/${chat._id}`;

/** The bells of one chat. */
export const chatBells = (chat: Parameters<typeof chatHref>[0]) => ({
	"payload.href": chatHref(chat),
	type: { $in: [GROUP_MENTION_NOTICE, GROUP_MESSAGE_NOTICE] },
});
