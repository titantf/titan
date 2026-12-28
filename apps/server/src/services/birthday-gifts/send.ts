// Wrap and send a birthday gift, in one transaction: every rule is checked
// (./eligibility.ts for who, ./rules.ts for what and for the transfer check a
// trade passes), the items leave the sender (./contents.ts), the gift row is
// written and the receiver is told.
// The route wraps this in `idempotent()`, so a retried request with the same
// key replays the first answer; the unique index { senderId, receiverId,
// birthdayYear } is the last guard against a second gift for one birthday.
import {
	BIRTHDAY_GIFT_NOTE_MAX,
	type BirthdayGift,
	type BirthdayWrap,
} from "@hype/contracts/birthday-gifts";
import { BirthdayGiftModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { cleanNote } from "../../lib/sanitize";
import { blockRefusal } from "../social/block-checks";
import {
	alreadySentError,
	type GiftActor,
	type GiftDoc,
	giftError,
} from "./common";
import { takeItems } from "./contents";
import { checkReceiver } from "./eligibility";
import { birthdayNotify, receivedNotice } from "./notices";
import {
	assertGiftContents,
	assertGiftTransfer,
	type GiftContentsInput,
} from "./rules";
import { giftDto } from "./views";

export type SendGiftInput = {
	note?: string;
	/** Keep this gift off the drops feed (#1061). */
	offFeed?: boolean;
	to: string;
	wrap: BirthdayWrap;
} & GiftContentsInput;

/** The one-gift-per-birthday index refused the insert (not some other index). */
const isSecondGift = (error: unknown): boolean =>
	isDuplicateKeyError(error) &&
	Boolean(
		(error as { keyPattern?: Record<string, unknown> }).keyPattern?.birthdayYear
	);

/** Send `input` from `actor` at `now`. Returns the gift as its sender sees it. */
export async function sendGift(
	actor: GiftActor,
	input: SendGiftInput,
	now: Date
): Promise<BirthdayGift> {
	try {
		return await withTransaction(async (session) => {
			const { receiver, window } = await checkReceiver(
				actor,
				input.to,
				now,
				session
			);
			const senderId = new mongoose.Types.ObjectId(String(actor.userId));
			// No gifts across a block, either way (#216).
			const blocked = await blockRefusal(senderId, receiver.userId);
			if (blocked) {
				throw giftError(403, "BLOCKED", blocked);
			}
			// The trade transfer check, both accounts, in this transaction.
			await assertGiftTransfer({
				actor: { steamId: actor.steamId, userId: senderId },
				counterpart: { steamId: receiver.steamId, userId: receiver.userId },
				now,
				session,
				step: "send",
			});
			const checked = await assertGiftContents(senderId, input, session);
			const giftId = new mongoose.Types.ObjectId();
			const items = await takeItems(senderId, checked, giftId, session);
			const [created] = await BirthdayGiftModel.create(
				[
					{
						_id: giftId,
						birthdayYear: window.birthdayYear,
						items,
						note: cleanNote(input.note ?? "", BIRTHDAY_GIFT_NOTE_MAX),
						...(input.offFeed ? { offFeed: true } : {}),
						receiverId: receiver.userId,
						receiverSteamId: receiver.steamId,
						senderId,
						senderSteamId: actor.steamId,
						state: "wrapped" as const,
						wrap: input.wrap,
					},
				],
				{ session }
			);
			await birthdayNotify(
				[
					receivedNotice({
						giftId,
						receiver,
						sender: {
							name: actor.name,
							steamId: actor.steamId,
							userId: senderId,
						},
						wrap: input.wrap,
					}),
				],
				session
			);
			return giftDto(created?.toObject() as GiftDoc, "sent", session);
		});
	} catch (error) {
		// Two sends racing for one birthday: the unique index lets one through.
		if (isSecondGift(error)) {
			throw alreadySentError();
		}
		throw error;
	}
}
