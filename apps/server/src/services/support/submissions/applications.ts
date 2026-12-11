// Staff applications (apply.php). Moderator is open to players; admin is open
// to current moderators; Hero (a community title, not a staff role: accepting
// one grants nothing, staff answer and close the ticket) is open to any player
// who is not staff. Each application opens a support ticket and, when the
// applicant opts in, a public candidacy that players can support
// (./candidates.ts).
import type { Question } from "@hype/contracts/staff-application-questions";
import { APPLICATION_QUESTIONS } from "@hype/contracts/staff-application-questions";
import type { StaffPosition } from "@hype/contracts/staff-applications";
import {
	applicationCategory,
	STAFF_POSITION_TITLES,
	STAFF_POSITIONS,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import {
	mongoose,
	StaffApplicationModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { alertStaff, DISCORD_COLORS } from "../discord";
import { supportConflict, supportForbidden } from "../errors";
import type { Actor } from "../tickets";
import { isStaffRole, openTicket } from "../tickets";
import { withTicketStatus } from "./shared";

/* ---------------------------------- input --------------------------------- */

/** English rating and free times: asked by the moderator and admin forms only. */
export interface ApplicationAvailability {
	english: number;
	stopWeekdays: string;
	stopWeekends: string;
	weekdays: string;
	weekends: string;
}

/** Answers keyed by question key, plus the fixed extras of the form. */
export interface StaffApplicationInput {
	answers: Record<string, string>;
	/** Null for positions whose form has no availability section (Hero). */
	availability: ApplicationAvailability | null;
	/** Show the pitch on the public candidate board so players can back it. */
	listed: boolean;
	pitch: string;
}

/** Inline answers ("**Label**: value") vs. block answers ("**Label**\n\nvalue"). */
const isInline = (q: Question) => q.kind !== "text";

/** Compile the answers into the legacy ticket markdown layout. */
export function staffApplicationMarkdown(
	position: StaffPosition,
	input: StaffApplicationInput,
	steamId: string | null | undefined,
	candidateId: string | null
): string {
	const sections = APPLICATION_QUESTIONS[position].map((section) => {
		const lines = section.questions.map((q) => {
			const value = input.answers[q.key] ?? "";
			const line = isInline(q)
				? `**${q.label}**: ${value}`
				: `**${q.label}**\n\n${value}`;
			// Steam ID comes from the session, never from the form.
			return q.key === "nickname"
				? `${line}\n\n**Steam ID**: ${steamId ?? ""}`
				: line;
		});
		const a = input.availability;
		if (section.extras === "availability" && a) {
			lines.push(
				`**English (0 to 100)**: ${a.english}`,
				`**Available on weekdays**: From ${a.weekdays} to ${a.stopWeekdays}`,
				`**Available on weekends**: From ${a.weekends} to ${a.stopWeekends}`
			);
		}
		return `#### ${section.title}\n\n${lines.join("\n\n")}`;
	});
	const pub = candidateId
		? `Listed for player support: [/apply/candidates/${candidateId}](/apply/candidates/${candidateId})`
		: "Not listed for player support (the applicant opted out).";
	const pitch = input.pitch ? `${input.pitch}\n\n` : "";
	return [`#### Public pitch\n\n${pitch}${pub}`, ...sections].join(
		"\n\n---\n\n"
	);
}

/** Back-compat alias for the legacy moderator form. */
export const moderatorApplicationMarkdown = (
	input: StaffApplicationInput,
	steamId: string | null | undefined
) => staffApplicationMarkdown("moderator", input, steamId, null);

/* --------------------------------- rules ---------------------------------- */

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

/** True when the user has any application whose ticket is still open. */
async function hasOpenApplication(userId: string) {
	const apps = await StaffApplicationModel.find(
		{ userId },
		{ ticketId: 1 }
	).lean();
	if (apps.length === 0) {
		return false;
	}
	return Boolean(
		await SupportTicketModel.exists({
			_id: { $in: apps.map((a) => a.ticketId) },
			status: { $ne: TICKET_STATUS.closed },
		})
	);
}

/** Why `actor` can't apply for `position`, or null when they can. */
function positionBlock(
	actor: Actor,
	position: StaffPosition,
	pending: boolean
): string | null {
	if (position !== "admin" && isStaffRole(actor.role)) {
		return position === "hero"
			? "Staff can't apply for Hero."
			: "You're already on the staff team.";
	}
	if (position === "admin" && actor.role !== "mod") {
		return actor.role === "admin" || actor.role === "root"
			? "You're already an admin."
			: "Open to current moderators only.";
	}
	return pending ? "You already have an application under review." : null;
}

/** Applications are rate-limited to a few a day; the history is a short, bounded list. */
const APPLICATION_HISTORY_LIMIT = 100;

export async function applicationOverview(actor: Actor) {
	const [rows, pending] = await Promise.all([
		StaffApplicationModel.find({ userId: actor.userId })
			.sort({ _id: -1 })
			.limit(APPLICATION_HISTORY_LIMIT)
			.lean(),
		hasOpenApplication(actor.userId),
	]);
	const positions = Object.fromEntries(
		STAFF_POSITIONS.map((p) => {
			const reason = positionBlock(actor, p, pending);
			return [p, { canApply: reason === null, reason }];
		})
	) as Record<StaffPosition, { canApply: boolean; reason: string | null }>;
	return {
		// Legacy fields (moderator) for older clients.
		canApply: positions.moderator.canApply,
		items: (await withTicketStatus(rows, APPLICATION_HISTORY_LIMIT)).items,
		positions,
		reason: positions.moderator.reason,
	};
}

/* --------------------------------- submit --------------------------------- */

export async function submitStaffApplication(
	actor: Actor,
	position: StaffPosition,
	input: StaffApplicationInput
) {
	const pending = await hasOpenApplication(actor.userId);
	const block = positionBlock(actor, position, false);
	if (block) {
		throw supportForbidden(block);
	}
	if (pending) {
		throw supportConflict(
			"APPLICATION_PENDING",
			"You already have an application under review."
		);
	}
	const title = STAFF_POSITION_TITLES[position];
	const nickname = input.answers.nickname || actor.name;
	const now = new Date();
	const applicationId = new mongoose.Types.ObjectId();
	const candidateId = input.listed ? String(applicationId) : null;
	const ticket = await withTransaction(async (session) => {
		const t = await openTicket({
			actor,
			category: applicationCategory(position),
			message: staffApplicationMarkdown(
				position,
				input,
				actor.steamId,
				candidateId
			),
			ref: { id: position, type: "application" },
			session,
			subject: `${title} Application (${nickname})`,
		});
		await StaffApplicationModel.create(
			[
				{
					_id: applicationId,
					createdAt: now,
					listed: input.listed,
					pitch: input.pitch,
					position,
					steamId: actor.steamId ?? undefined,
					supportClosesAt: new Date(
						now.getTime() + SUPPORT_RULES.windowDays * 86_400_000
					),
					ticketId: t._id,
					type: `${title} Application (${MONTH_YEAR.format(now)})`,
					userId: actor.userId,
				},
			],
			{ session }
		);
		return t;
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.pitch || input.answers.why || "",
		ticketNumber: ticket.number,
		title: `New ${title} Application #${ticket.number} (${nickname})`,
	});
	return { candidateId, number: ticket.number };
}

/** Back-compat wrapper for the legacy POST /applications/moderator body. */
export const submitModeratorApplication = (
	actor: Actor,
	input: StaffApplicationInput
) => submitStaffApplication(actor, "moderator", input);
