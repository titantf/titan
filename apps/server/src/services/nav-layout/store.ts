// A player's saved sidebar layouts (one row per account and surface, the
// NavLayout model). The server keeps every id it is sent; the clients merge
// with their own items (@hype/contracts/nav-layout-merge).
import {
	type NavLayout,
	type NavLayouts,
	type NavSurface,
	parseNavLayout,
} from "@hype/contracts/nav-layout";
import { mongoose, NavLayoutModel } from "@hype/db";

const userObjectId = (userId: string) => new mongoose.Types.ObjectId(userId);

interface StoredRow {
	sections?: { hidden?: string[]; id: string; order?: string[] }[];
	surface: string;
	updatedAt: Date;
}

/** A stored row as the API sends it; null when it no longer has a valid shape. */
export function toNavLayout(row: StoredRow): NavLayout | null {
	return parseNavLayout({
		sections: (row.sections ?? []).map((section) => ({
			hidden: section.hidden ?? [],
			id: section.id,
			order: section.order ?? [],
		})),
		updatedAt: row.updatedAt.toISOString(),
		version: 1,
	});
}

/** Both surfaces' saved layouts; null where the player keeps the default. */
export async function readNavLayouts(userId: string): Promise<NavLayouts> {
	const rows = await NavLayoutModel.find({ userId: userObjectId(userId) })
		.select({ sections: 1, surface: 1, updatedAt: 1 })
		.lean<StoredRow[]>();
	const of = (surface: NavSurface) => {
		const row = rows.find((r) => r.surface === surface);
		return row ? toNavLayout(row) : null;
	};
	return { launcher: of("launcher"), web: of("web") };
}

/**
 * Replaces the player's layout of `surface` and answers it as stored. The
 * save time is the server's, whatever the client sent.
 */
export async function saveNavLayout(
	userId: string,
	surface: NavSurface,
	layout: NavLayout,
	now = new Date()
): Promise<NavLayout> {
	const sections = layout.sections.map(({ hidden, id, order }) => ({
		hidden,
		id,
		order,
	}));
	await NavLayoutModel.updateOne(
		{ surface, userId: userObjectId(userId) },
		{ $set: { sections, updatedAt: now, version: 1 } },
		{ upsert: true }
	);
	return { sections, updatedAt: now.toISOString(), version: 1 };
}

/** Back to the default sidebar; answers whether a layout was saved. */
export async function removeNavLayout(
	userId: string,
	surface: NavSurface
): Promise<boolean> {
	const result = await NavLayoutModel.deleteOne({
		surface,
		userId: userObjectId(userId),
	});
	return result.deletedCount > 0;
}
