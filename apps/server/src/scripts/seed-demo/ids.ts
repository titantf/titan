// Ids of seeded documents for the e2e route manifest
// (apps/web/e2e/routes.ts resolves `[param]` segments from this file).
// Recomputed from the database on every run, so re-runs stay consistent.
import {
	BlogPostModel,
	CalendarPostModel,
	CampaignModel,
	CoinflipModel,
	EventModel,
	ForumCategoryModel,
	ForumThreadModel,
	GameServerModel,
	GiveawayModel,
	HelpArticleModel,
	HelpCategoryModel,
	ItemHistoryModel,
	MarketListingModel,
	NovusMapModel,
	NovusMissionModel,
	NovusSessionModel,
	PatchModel,
	PostModel,
	StartupInvoiceModel,
	StartupOrderModel,
	SupportTicketModel,
	UpdateEntryModel,
	VoteModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import type { Seeder } from "./context";
import { DEMO_PEOPLE } from "./data";
import { DEMO_GUILD_TAG } from "./sections/guilds";

export interface SeedIds {
	/** Seeded people by key (e2e storage states pick the user/admin from here). */
	people: {
		key: string;
		id: string;
		name: string;
		role: string;
		steamId: string;
	}[];
	/** Route param name → value (`[id]` values are per route, see `routes`). */
	routes: Record<string, string>;
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

export async function collectSeedIds(s: Seeder): Promise<SeedIds> {
	const user = s.user("u06");
	const other = s.user("u07");
	const [
		blog,
		calendar,
		campaign,
		coinflip,
		event,
		forumCategory,
		thread,
		server,
		giveaway,
		article,
		helpCategory,
		listing,
		novusMap,
		novusMission,
		novusSession,
		patch,
		post,
		invoice,
		order,
		ticket,
		update,
		vote,
		submission,
	] = await Promise.all([
		BlogPostModel.findOne({ visible: true }).sort({ _id: 1 }).lean(),
		CalendarPostModel.findOne({}).sort({ _id: 1 }).lean(),
		CampaignModel.findOne({ slug: "harvest-moon" }).lean(),
		CoinflipModel.findOne({ ended: true }).sort({ number: 1 }).lean(),
		EventModel.findOne({ hostId: user.id, pending: false }).lean(),
		ForumCategoryModel.findOne({ name: "General Discussion" }).lean(),
		ForumThreadModel.findOne({ title: "Rate my loadout" }).lean(),
		GameServerModel.findOne({ featured: true }).sort({ _id: 1 }).lean(),
		GiveawayModel.findOne({}).sort({ _id: 1 }).lean(),
		HelpArticleModel.findOne({}).sort({ number: 1 }).lean(),
		HelpCategoryModel.findOne({}).sort({ _id: 1 }).lean(),
		MarketListingModel.findOne({}).sort({ _id: 1 }).lean(),
		NovusMapModel.findOne({ name: "mvm_coaltown" }).lean(),
		NovusMissionModel.findOne({}).sort({ _id: 1 }).lean(),
		NovusSessionModel.findOne({}).sort({ _id: 1 }).lean(),
		PatchModel.findOne({}).sort({ _id: -1 }).lean(),
		PostModel.findOne({}).sort({ _id: 1 }).lean(),
		StartupInvoiceModel.findOne({ userId: user.id }).sort({ number: 1 }).lean(),
		StartupOrderModel.findOne({ userId: user.id }).lean(),
		SupportTicketModel.findOne({ userId: user.id }).lean(),
		UpdateEntryModel.findOne({}).sort({ date: -1, _id: -1 }).lean(),
		VoteModel.findOne({}).sort({ _id: 1 }).lean(),
		WorkshopSubmissionModel.findOne({}).sort({ _id: 1 }).lean(),
	]);
	// The copy with the fullest story: the seeded one that was traded.
	const storyEntry =
		(await ItemHistoryModel.findOne({ event: "traded" })
			.sort({ _id: -1 })
			.lean()) ?? (await ItemHistoryModel.findOne({}).sort({ _id: -1 }).lean());
	const anyEvent =
		event ?? (await EventModel.findOne({ pending: false }).lean());
	const field = <T>(doc: T | null, key: string) =>
		str((doc as Record<string, unknown> | null)?.[key]);
	return {
		people: DEMO_PEOPLE.map((p) => {
			const u = s.user(p.key);
			return {
				id: u.id,
				key: p.key,
				name: p.name,
				role: u.role,
				steamId: u.steamId,
			};
		}),
		routes: {
			"activity/[id]": str(post?._id),
			"admin/commerce/orders/[userId]": user.id,
			"admin/support/invoices/[number]": field(invoice, "number"),
			"admin/support/servers/[number]": field(order, "number"),
			"admin/support/tickets/[number]": field(ticket, "number"),
			"admin/users/[id]": s.user("u33").id,
			"battlepass/[slug]": field(campaign, "slug"),
			"blog/[id]": str(blog?._id),
			"calendar/[id]": str(calendar?._id),
			"casino/coinflips/[number]": field(coinflip, "number"),
			"casino/giveaways/[id]": str(giveaway?._id),
			"collection/[user]": other.steamId,
			"events/[id]": str(anyEvent?._id),
			"forum/category/[id]": str(forumCategory?._id),
			"forum/thread/[id]": str(thread?._id),
			"guilds/[tag]": DEMO_GUILD_TAG,
			"help/article/[number]": field(article, "number"),
			"help/topics/[topic]": str(helpCategory?._id),
			"inventory/[user]": other.steamId,
			"item/[serial]": field(storyEntry, "serial"),
			"maps/[map]": "mvm_coaltown",
			"market/[item]": field(listing, "itemId"),
			"novus/games/[code]": field(novusSession, "code"),
			"novus/maps/[name]": field(novusMap, "name"),
			"novus/missions/[slug]": field(novusMission, "name"),
			"patches/[number]": field(patch, "number"),
			"profiles/[key]": other.steamId,
			"servers/[slug]": str(server?._id),
			"startups/invoices/[number]": field(invoice, "number"),
			"startups/servers/[number]": field(order, "number"),
			"tickets/[number]": field(ticket, "number"),
			"u/[steamId]": other.steamId,
			"updates/[slug]": field(update, "slug"),
			"votes/[id]": str(vote?._id),
			"workshop/[id]": str(submission?._id),
		},
	};
}
