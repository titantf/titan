// Mails to many players leave out banned ones. An account mail (a ban notice, a
// sign-in link) does not ask here.
import { UserModel } from "@hype/db";
import { userMirrorBanned } from "@hype/db/lib/bans";

/** The ones of `userIds` who are banned at `now`. */
export async function bannedUserIds(
	userIds: string[],
	now: Date
): Promise<Set<string>> {
	const rows = await UserModel.find({ _id: { $in: userIds }, banned: true })
		.select({ banExpires: 1, banned: 1 })
		.lean<
			{
				_id: { toString: () => string };
				banExpires?: Date | null;
				banned?: boolean | null;
			}[]
		>();
	return new Set(
		rows.filter((u) => userMirrorBanned(u, now)).map((u) => String(u._id))
	);
}
