// Which ban the ban notice email tells about (triggers.ts emailBanNotice).
import { UserModel } from "@hype/db";

type Id = { toString: () => string } | string;

/**
 * The ban that keeps the player out: this one, or the one their account carries
 * already when that lasts longer. The mail tells until when the account is
 * banned, so a day's ban next to a permanent one must not promise tomorrow.
 */
export async function banThatHolds(ban: {
	expiresAt: Date | null;
	reason: string;
	userId: Id;
}): Promise<{ expiresAt: Date | null; reason: string }> {
	if (!ban.expiresAt) {
		return ban;
	}
	const user = await UserModel.findById(String(ban.userId))
		.select({ banExpires: 1, banned: 1, banReason: 1 })
		.lean<{
			banExpires?: Date | null;
			banned?: boolean | null;
			banReason?: string | null;
		}>();
	const until = user?.banExpires ?? null;
	if (!user?.banned || (until && until <= ban.expiresAt)) {
		return ban;
	}
	return { expiresAt: until, reason: user.banReason ?? "" };
}
