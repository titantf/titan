import { BanModel, UserModel } from "@hype/db";

export interface BanInfo {
	createdAt: Date;
	expiresAt: Date | null;
	id: string;
	/** Legacy ban id when imported (shown as "Ban ID"). */
	legacyId: number | string | null;
	permanent: boolean;
	reason: string;
}

/**
 * Active ban of a player. Legacy rule: a row is active if length = 0
 * (permanent) or date + length > now; a permanent ban takes precedence.
 * Falls back to the Better Auth admin-plugin ban on the user document.
 */
export async function getActiveBan(
	steamId: string,
	now = new Date()
): Promise<BanInfo | null> {
	const rows = await BanModel.find({
		$or: [{ permanent: true }, { expiresAt: { $gt: now } }],
		revokedAt: { $exists: false },
		steamId,
	})
		.sort([
			["permanent", -1],
			["expiresAt", -1],
		])
		.limit(1)
		.lean();
	const [row] = rows;
	if (row) {
		return {
			createdAt: row.createdAt,
			expiresAt: row.permanent ? null : (row.expiresAt ?? null),
			id: String(row._id),
			legacyId: (row.legacyId as number | string | undefined) ?? null,
			permanent: row.permanent,
			reason: row.reason,
		};
	}
	const user = await UserModel.findOne({ steamId })
		.select({ banExpires: 1, banned: 1, banReason: 1, updatedAt: 1 })
		.lean();
	if (!user?.banned) {
		return null;
	}
	if (user.banExpires && user.banExpires.getTime() <= now.getTime()) {
		return null;
	}
	return {
		createdAt: user.updatedAt,
		expiresAt: user.banExpires ?? null,
		id: String(user._id),
		legacyId: null,
		permanent: !user.banExpires,
		reason: user.banReason ?? "",
	};
}
