// support.report (legacy titan/report.sp, rows 112–114 and quest reports row
// 270), social.wedding (legacy titan/external/couple.sp, row 275) and the
// weddings plugin's divorce / couple-score relays (social.divorce,
// social.coupleScore) that keep `Marriage` in step with the plugin.
import { ActivityModel, ProfileModel, SupportReportModel } from "@hype/db";
import {
	socialCoupleScore,
	socialDivorce,
	socialWedding,
	supportReport,
} from "@hype/game-contract";

import {
	recordCoupleScore,
	recordDivorce,
	recordMarriage,
} from "../../chat/couples";
import { SITE_URL } from "../../support/constants";
import { alertStaff, DISCORD_COLORS } from "../../support/discord";
import { queueTicketIssue } from "../../support/github-issues";
import { openTicket, ticketHref } from "../../support/tickets";
import { registerEvent } from "../core/registry";
import type { ObjectId } from "../core/types";

/**
 * Only official servers write `Marriage`: the weddings plugin's canonical
 * tables live with the official servers, and any token holder can start a
 * session for any player (ARCHITECTURE §9.2), so a community or dev token
 * could otherwise divorce or marry arbitrary players or post a couple score of
 * 2^31 to the public /couples leaderboard. Their events are applied as no-ops.
 */
const syncsMarriages = (ctx: { server: { trust: string } }): boolean =>
	ctx.server.trust === "official";

/** A couple is announced once per this window (the weddings plugin fires once per marriage). */
const WEDDING_REPEAT_MS = 24 * 3_600_000;

export function registerSocial(): void {
	registerEvent(supportReport, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		const where =
			payload.wave > 0
				? `${payload.map} Wave ${payload.wave} @ ${ctx.server.address}`
				: `${payload.map} @ ${ctx.server.address}`;
		const subject = `${payload.category} (${where})`.slice(0, 200);
		const ticket = await openTicket({
			actor: {
				name: ctx.profile?.name ?? steamId,
				role: "user",
				steamId,
				userId: String(ctx.userId),
			},
			category: payload.category,
			message: payload.message,
			ref: { id: ctx.eventId, type: "bug" },
			session,
			source: "game",
			subject,
		});
		await SupportReportModel.create(
			[
				{
					createdAt: ctx.occurredAt,
					kind: "bug",
					steamId,
					ticketId: ticket._id,
					type: subject,
					userId: ctx.userId ?? undefined,
				},
			],
			{ session }
		);
		ctx.afterCommit(() => {
			alertStaff({
				color: DISCORD_COLORS.created,
				description: payload.message,
				ticketNumber: ticket.number,
				title: `New Ticket #${ticket.number}: ${payload.category} (in-game report)`,
			});
			queueTicketIssue(ticket.number, payload.category);
		});
		return {
			ticket: ticket.number,
			url: `${SITE_URL}${ticketHref(ticket.number)}`,
		};
	});

	registerEvent(socialWedding, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		if (payload.partnerSteamId === steamId) {
			return ctx.reject("INVALID_PAYLOAD", "Cannot marry yourself");
		}
		const partner = await ProfileModel.findOne(
			{ steamId: payload.partnerSteamId },
			{ name: 1, steamId: 1, userId: 1 },
			{ session }
		).lean<{ name?: string; steamId: string; userId: ObjectId }>();
		if (!partner) {
			return ctx.reject("NOT_PRESENT", "Partner unknown");
		}
		if (syncsMarriages(ctx)) {
			await recordMarriage({
				accepter: { steamId, userId: ctx.userId },
				proposer: { steamId: partner.steamId, userId: partner.userId },
				session,
				since: ctx.occurredAt,
			});
		}
		const pair = [steamId, payload.partnerSteamId].sort().join(":");
		const recent = await ActivityModel.exists({
			createdAt: {
				$gt: new Date(ctx.occurredAt.getTime() - WEDDING_REPEAT_MS),
			},
			refId: pair,
			type: "social.wedding",
		}).session(session);
		if (recent) {
			return { posted: false };
		}
		await ActivityModel.create(
			[
				{
					actorId: ctx.userId,
					createdAt: ctx.occurredAt,
					payload: {
						accepter: { name: ctx.profile?.name ?? "", steamId },
						proposer: { name: partner.name ?? "", steamId: partner.steamId },
						server: ctx.server.name,
					},
					refId: pair,
					refType: "couple",
					type: "social.wedding",
					visibility: "public",
				},
			],
			{ session }
		);
		return { posted: true };
	});

	registerEvent(socialDivorce, (ctx, _payload, session) =>
		syncsMarriages(ctx)
			? recordDivorce(ctx.steamId as string, session)
			: Promise.resolve({ removed: false })
	);

	registerEvent(socialCoupleScore, (ctx, payload, session) =>
		syncsMarriages(ctx)
			? recordCoupleScore(ctx.steamId as string, payload.score, session)
			: Promise.resolve({ updated: false })
	);
}
