// Guild invite links (issue #688): officers and the owner make a link that
// works until its end date and, if they set one, for a number of joins; they
// can cancel it any time (the row is deleted). Anyone can open the link page;
// a signed-in player in no guild joins through it, even when the guild only
// takes invited players (the link is the invite). The use count is a guarded
// `$inc` in the same transaction as the member insert, so a link with one use
// left admits exactly one player; seats still cap every join.
import { randomInt } from "node:crypto";

import {
	type CreateGuildLinkInput,
	GUILD_MAX_OPEN_LINKS,
	type GuildLink,
	type GuildLinkPreview,
	type GuildLinks,
} from "@hype/contracts/guild-social";
import {
	GuildInviteLinkModel,
	GuildMemberModel,
	GuildModel,
	mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { loadUserCards } from "../core/user-cards";
import { type GuildLean, toSummary } from "./dto";
import { GuildError } from "./errors";
import {
	addMember,
	type GuildActor,
	holdGuild,
	holdRank,
	loadGuildByTag,
	type ObjectId,
	oid,
	requireFreeSeat,
	requireRank,
} from "./guards";
import { requireNoGuild } from "./membership";
import { toPlayer } from "./read";
import { afterMembershipChange } from "./stats";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const CODE_LENGTH = 10;
const DAY_MS = 24 * 3_600_000;

interface LinkLean {
	_id: ObjectId;
	byId: ObjectId;
	code: string;
	createdAt: Date;
	expiresAt: Date;
	guildId: ObjectId;
	maxUses?: number | null;
	uses: number;
}

const newCode = (): string =>
	Array.from(
		{ length: CODE_LENGTH },
		() => CODE_CHARS[randomInt(CODE_CHARS.length)]
	).join("");

/** Filter: the link still works (not ended, uses left). */
const usable = (now: Date) => ({
	$or: [{ maxUses: null }, { $expr: { $lt: ["$uses", "$maxUses"] } }],
	expiresAt: { $gt: now },
});

const linkEnded = () =>
	new GuildError(
		404,
		"GUILD_LINK_NOT_FOUND",
		"This invite link has ended or was cancelled."
	);

async function toLinkDtos(rows: LinkLean[]): Promise<GuildLink[]> {
	const cards = await loadUserCards(rows.map((r) => r.byId));
	return rows.map((r) => ({
		by: toPlayer(String(r.byId), cards.get(String(r.byId))),
		code: r.code,
		createdAt: r.createdAt.toISOString(),
		expiresAt: r.expiresAt.toISOString(),
		id: String(r._id),
		maxUses: r.maxUses ?? null,
		uses: r.uses,
	}));
}

/** GET /:tag/links: the guild's working links (officers, owner). */
export async function listGuildLinks(
	actor: GuildActor,
	tag: string
): Promise<GuildLinks> {
	const guild = await loadGuildByTag(tag);
	await requireRank(guild, actor.id, "invite");
	const rows = await GuildInviteLinkModel.find({
		guildId: guild._id,
		...usable(new Date()),
	})
		.sort({ createdAt: -1 })
		.limit(GUILD_MAX_OPEN_LINKS)
		.lean<LinkLean[]>();
	return { items: await toLinkDtos(rows) };
}

/** POST /:tag/links: a new link (officers, owner; GUILD_MAX_OPEN_LINKS open at once). */
export async function createGuildLink(
	actor: GuildActor,
	tag: string,
	input: CreateGuildLinkInput
): Promise<GuildLink> {
	const now = new Date();
	const row = await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await holdRank(guild, actor.id, "invite", session);
		const open = await GuildInviteLinkModel.countDocuments(
			{ guildId: guild._id, ...usable(now) },
			{ session }
		);
		if (open >= GUILD_MAX_OPEN_LINKS) {
			throw new GuildError(
				409,
				"GUILD_LINK_LIMIT",
				`This guild already has ${GUILD_MAX_OPEN_LINKS} invite links. Cancel one first.`
			);
		}
		await holdGuild(guild, session);
		const [doc] = await GuildInviteLinkModel.create(
			[
				{
					byId: oid(actor.id),
					code: newCode(),
					expiresAt: new Date(now.getTime() + input.days * DAY_MS),
					guildId: guild._id,
					...(input.maxUses ? { maxUses: input.maxUses } : {}),
					uses: 0,
				},
			],
			{ session }
		);
		if (!doc) {
			throw new Error("invite link insert returned nothing");
		}
		return doc.toObject() as unknown as LinkLean;
	}).catch((error: unknown) => {
		// 57^10 codes: a clash is a retry, not a user error.
		if (isDuplicateKeyError(error)) {
			throw new GuildError(409, "GUILD_LINK_RETRY", "Try that again.");
		}
		throw error;
	});
	const [dto] = await toLinkDtos([row]);
	if (!dto) {
		throw new Error("invite link dto missing");
	}
	return dto;
}

/** DELETE /:tag/links/:id: cancel a link (officers, owner). */
export async function cancelGuildLink(
	actor: GuildActor,
	tag: string,
	linkId: string
): Promise<{ deleted: boolean }> {
	const guild = await loadGuildByTag(tag);
	await requireRank(guild, actor.id, "invite");
	if (!mongoose.isObjectIdOrHexString(linkId)) {
		return { deleted: false };
	}
	const removed = await GuildInviteLinkModel.deleteOne({
		_id: oid(linkId),
		guildId: guild._id,
	});
	return { deleted: removed.deletedCount > 0 };
}

/** GET /invite-links/:code: the guild a link opens (anyone). */
export async function previewGuildLink(
	code: string,
	viewerId: string | null
): Promise<GuildLinkPreview> {
	const link = await GuildInviteLinkModel.findOne({
		code,
		...usable(new Date()),
	}).lean<LinkLean>();
	const guild = link
		? await GuildModel.findById(link.guildId).lean<GuildLean>()
		: null;
	if (!(link && guild)) {
		throw linkEnded();
	}
	let guildTag: string | null = null;
	if (viewerId) {
		const mine = await GuildMemberModel.findOne(
			{ userId: oid(viewerId) },
			"guildId"
		).lean<{ guildId: ObjectId }>();
		guildTag = mine
			? ((
					await GuildModel.findById(mine.guildId, "tag").lean<{
						tag: string;
					}>()
				)?.tag ?? null)
			: null;
	}
	return {
		expiresAt: link.expiresAt.toISOString(),
		guild: { ...toSummary(guild), description: guild.description ?? "" },
		usesLeft:
			typeof link.maxUses === "number"
				? Math.max(0, link.maxUses - link.uses)
				: null,
		viewer: { guildTag, signedIn: Boolean(viewerId) },
	};
}

/** POST /invite-links/:code/join: join the link's guild (player in no guild). */
export async function joinByGuildLink(
	actor: GuildActor,
	code: string
): Promise<{ tag: string }> {
	const now = new Date();
	const guild = await withTransaction(async (session) => {
		const link = await GuildInviteLinkModel.findOne(
			{ code, ...usable(now) },
			null,
			{ session }
		).lean<LinkLean>();
		const g = link
			? await GuildModel.findById(link.guildId, null, {
					session,
				}).lean<GuildLean>()
			: null;
		if (!(link && g)) {
			throw linkEnded();
		}
		await requireNoGuild(g, actor, session);
		requireFreeSeat(g);
		const used = await GuildInviteLinkModel.updateOne(
			{ _id: link._id, ...usable(now) },
			{ $inc: { uses: 1 } },
			{ session }
		);
		if (used.matchedCount === 0) {
			throw linkEnded();
		}
		await addMember(g, actor, "member", session, {
			byId: link.byId,
			via: "link",
		});
		return g;
	});
	await afterMembershipChange(guild._id);
	return { tag: guild.tag };
}
