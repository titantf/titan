// Discord DMs that wait in the relay queue (./relays) keep the Discord account
// they were made for. When that link goes, or its owner no longer lets Titan
// message them, what still waits is removed here, so it never reaches an
// account that is not the player's any more.
import { type mongoose, SupportRelayModel } from "@hype/db";

/**
 * Remove what waits for these Discord accounts. Call it once the link is gone:
 * the account-deleted notice is queued after that and still goes out.
 */
export async function dropDiscordRelays(
	discordIds: readonly string[],
	options: { session?: mongoose.ClientSession } = {}
): Promise<void> {
	if (discordIds.length === 0) {
		return;
	}
	await SupportRelayModel.deleteMany(
		{ channel: "discord", state: "pending", target: { $in: [...discordIds] } },
		options
	);
}

/**
 * Remove what waits only because the owner let Titan message them. Answers to
 * their own tickets do not need that setting and stay.
 */
export async function dropUnaskedRelays(discordId: string): Promise<void> {
	await SupportRelayModel.deleteMany({
		channel: "discord",
		state: "pending",
		target: discordId,
		ticketId: null,
		ticketNumber: null,
	});
}
