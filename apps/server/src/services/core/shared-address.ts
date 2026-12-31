// Two accounts that signed in from one internet connection lately: most likely
// one person. For the few places where that must not happen, such as two sides
// of a deal (#1758) or two chairs at a poker table (#848). It reads the
// sessions the site keeps anyway. Never tell a player which account it was.
import { rateLimitSubjectIp } from "@hype/contracts/client-ip";
import { type mongoose, SessionModel } from "@hype/db";

type Id = mongoose.Types.ObjectId | string;

const DAY_MS = 86_400_000;
/** Sign-ins used this recently are compared, however old they are. */
const ADDRESS_DAYS = 30;
/** The last used sign-ins that are read, for each account. */
const SIGN_INS = 100;
/** Never tell two players apart. */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::/64", "unknown"]);

/** The connections `userIds` signed in from; an IPv6 one is its /64. */
async function connectionsOf(
	userIds: readonly Id[],
	now: Date,
	session?: mongoose.ClientSession
): Promise<Set<string>> {
	const rows = await SessionModel.find(
		{
			updatedAt: { $gte: new Date(now.getTime() - ADDRESS_DAYS * DAY_MS) },
			userId: { $in: [...userIds] },
		},
		{ ipAddress: 1 },
		session ? { session } : {}
	)
		.sort({ updatedAt: -1 })
		.limit(SIGN_INS * userIds.length)
		.lean<{ ipAddress?: string | null }[]>();
	return new Set(
		rows
			.map(({ ipAddress }) => rateLimitSubjectIp(ipAddress ?? "unknown"))
			.filter((address) => address !== "" && !LOOPBACK.has(address))
	);
}

/** `userId` and one of `others` signed in from one connection lately. */
export async function sharesAddress(
	userId: Id,
	others: readonly Id[],
	now: Date,
	session?: mongoose.ClientSession
): Promise<boolean> {
	if (others.length === 0) {
		return false;
	}
	// One after the other: a transaction runs one read at a time.
	const own = await connectionsOf([userId], now, session);
	if (own.size === 0) {
		return false;
	}
	const theirs = await connectionsOf(others, now, session);
	return [...own].some((address) => theirs.has(address));
}
