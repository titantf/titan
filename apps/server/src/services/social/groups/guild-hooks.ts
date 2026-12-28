// What a guild tells its chat (#1964). The chat asks the guild who is in on
// every request, so joining and leaving need no copy here: only the live
// update, in the transaction of the change, and the end of the chat with its
// guild. Imports nothing of the guild services, which call it.
import {
	GroupChatMemberModel,
	GroupChatModel,
	GroupInviteModel,
	GroupMessageModel,
	GroupReadModel,
	type mongoose,
	NotificationModel,
} from "@hype/db";

import { chatBells } from "./bell-kinds";
import { signalChanged, signalMembers } from "./signals";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Deletes a chat and all it holds. */
export async function deleteChatRows(
	chatId: ObjectId,
	session: Session
): Promise<void> {
	await GroupMessageModel.deleteMany({ chatId }, { session });
	await GroupChatMemberModel.deleteMany({ chatId }, { session });
	await GroupInviteModel.deleteMany({ chatId }, { session });
	await GroupReadModel.deleteMany({ chatId }, { session });
	await GroupChatModel.deleteOne({ _id: chatId }, { session });
}

/**
 * The bells of the chat are read for players who are no longer in it. All
 * guild chats have one address, so an old bell would keep the first message
 * in the next guild's chat from ringing (#4316).
 */
async function endBells(
	guildId: ObjectId,
	userIds: readonly ObjectId[],
	session: Session
): Promise<void> {
	await NotificationModel.updateMany(
		{
			...chatBells({ _id: guildId, kind: "guild" }),
			read: false,
			recipientId: { $in: [...userIds] },
		},
		{ $set: { read: true, viewed: true } },
		{ session }
	);
}

/** A player joined or changed rank. */
export const guildChatMemberChanged = (
	guildId: ObjectId,
	userId: ObjectId,
	session: Session
): Promise<void> =>
	signalMembers({ _id: guildId, kind: "guild" }, session, [userId]);

/**
 * A member became the owner. Nobody may silence or unsilence an owner, so a
 * silence from before ends here (#4481).
 */
export async function guildChatOwnerChanged(
	guildId: ObjectId,
	userId: ObjectId,
	session: Session
): Promise<void> {
	await GroupChatMemberModel.updateOne(
		{ chatId: guildId, userId },
		{ $set: { silencedAt: null } },
		{ session }
	);
	await guildChatMemberChanged(guildId, userId, session);
}

/** A player left or was kicked. */
export async function guildChatMemberLeft(
	guildId: ObjectId,
	userId: ObjectId,
	session: Session
): Promise<void> {
	await endBells(guildId, [userId], session);
	await guildChatMemberChanged(guildId, userId, session);
}

/** The guild is gone: so is its chat, and everybody who was in hears it. */
export async function guildChatDeleted(
	guildId: ObjectId,
	members: readonly ObjectId[],
	session: Session
): Promise<void> {
	await deleteChatRows(guildId, session);
	await endBells(guildId, members, session);
	await signalChanged(guildId, members, session);
}
