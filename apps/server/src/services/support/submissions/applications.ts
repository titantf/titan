// Staff applications (apply.php). Moderator is open to players; admin comes
// after it, for current moderators with a moderator's record (#1509); Hero (a community title, not a staff role: accepting
// one grants nothing, staff answer and close it) is open to any player
// who is not staff. Card designer (#897) is open to any signed-in player until
// its deadline (cardDesignerApplicationsOpen); staff accept one with the action
// in ./card-designer-review.ts, which gives the title and sends the brief. Each
// application opens a conversation with staff (its own record, ../cases.ts,
// #1629) and, when the applicant opts in (not for card designers), a public
// candidacy that players can support (./candidates.ts).
import {
	APPLICATION_STATUSES,
	isDecidedApplicationStatus,
} from "@hype/contracts/admin-applications";
import { cardDesignerApplicationsOpen } from "@hype/contracts/card-designers";
import {
	APPLICATION_QUESTIONS,
	type Question,
} from "@hype/contracts/staff-application-questions";
import {
	applicationCategory,
	isCandidatePosition,
	STAFF_POSITION_TITLES,
	STAFF_POSITIONS,
	type StaffPosition,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import type { DryRunResult, ViewAs } from "@hype/contracts/staff-eligibility";
import { mongoose, StaffApplicationModel, TICKET_STATUS } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { CASE_STORES, casesById } from "../cases";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { supportConflict, supportForbidden } from "../errors";
import { type ClientSession, LOCK_TX, lockSends } from "../mongo";
import { type Actor, isStaffRole, openTicket } from "../tickets";
import {
	assertEligible,
	eligibilityFor,
	eligibilitySummary,
	ineligibleReason,
} from "./eligibility";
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

/** Compile the answers into the legacy markdown layout. */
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
	if (!isCandidatePosition(position)) {
		// No candidacy, so no pitch section (card designers).
		return sections.join("\n\n---\n\n");
	}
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

const DECIDED_STATUSES = APPLICATION_STATUSES.filter(
	isDecidedApplicationStatus
);

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

/** The user's applications that are neither accepted nor rejected. */
const undecidedApplications = (userId: string, session?: ClientSession) =>
	StaffApplicationModel.find(
		{ acceptedAt: null, status: { $nin: DECIDED_STATUSES }, userId },
		{ ticketId: 1 }
	)
		.session(session ?? null)
		.lean();

/**
 * True when the user has an application staff still have to decide. One that
 * is accepted or rejected counts no more, also while its conversation is open:
 * staff write the reason there after the decision.
 */
async function hasOpenApplication(userId: string) {
	const apps = await undecidedApplications(userId);
	if (apps.length === 0) {
		return false;
	}
	const threads = await casesById(apps.map((a) => a.ticketId));
	return [...threads.values()].some((t) => t.status !== TICKET_STATUS.closed);
}

const applicationPending = () =>
	supportConflict(
		"APPLICATION_PENDING",
		"You already have an application under review."
	);

/**
 * First in the transaction that saves one: the same form sent from two tabs
 * at once passes `hasOpenApplication` twice, so the second is refused here.
 */
async function assertNoneSentMeanwhile(userId: string, session: ClientSession) {
	await lockSends(`application:${userId}`, session);
	const apps = await undecidedApplications(userId, session);
	const open = await CASE_STORES.application.records
		.exists({
			_id: { $in: apps.map((a) => a.ticketId) },
			status: { $ne: TICKET_STATUS.closed },
		})
		.session(session);
	if (open) {
		throw applicationPending();
	}
}

/** Why `actor` can't apply for `position`, or null when they can. */
function positionBlock(
	actor: Actor,
	position: StaffPosition,
	pending: boolean,
	now: Date
): string | null {
	if (position === "card-designer") {
		if (!cardDesignerApplicationsOpen(now)) {
			return "Card designer applications are closed.";
		}
		return pending ? "You already have an application under review." : null;
	}
	if (position !== "admin" && isStaffRole(actor.role)) {
		return position === "hero"
			? "Staff can't apply for Hero."
			: "You're already on the staff team.";
	}
	if (position === "admin" && actor.role !== "mod") {
		return actor.role === "admin" || actor.role === "root"
			? "You're already an admin."
			: "Admin comes after Moderator. Become a moderator first.";
	}
	return pending ? "You already have an application under review." : null;
}

/** Applications are rate-limited to a few a day; the history is a short, bounded list. */
const APPLICATION_HISTORY_LIMIT = 100;

export async function applicationOverview(actor: Actor, now = new Date()) {
	const [rows, pending, eligibility] = await Promise.all([
		StaffApplicationModel.find({ userId: actor.userId })
			.sort({ _id: -1 })
			.limit(APPLICATION_HISTORY_LIMIT)
			.lean(),
		hasOpenApplication(actor.userId),
		eligibilitySummary(actor),
	]);
	// `canApply`: the form opens (role and open application). `eligibility`:
	// how many requirements (#500) the account meets; submit needs all of them.
	const positions = Object.fromEntries(
		STAFF_POSITIONS.map((p) => {
			const reason = positionBlock(actor, p, pending, now);
			return [
				p,
				{ canApply: reason === null, eligibility: eligibility[p], reason },
			];
		})
	) as Record<
		StaffPosition,
		{
			canApply: boolean;
			eligibility: { eligible: boolean; met: number; total: number };
			reason: string | null;
		}
	>;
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
	input: StaffApplicationInput,
	now = new Date()
) {
	const pending = await hasOpenApplication(actor.userId);
	const block = positionBlock(actor, position, false, now);
	if (block) {
		throw supportForbidden(block);
	}
	if (pending) {
		throw applicationPending();
	}
	// Every requirement (#500) is checked again here, whatever the form showed.
	await assertEligible(actor, position);
	const title = STAFF_POSITION_TITLES[position];
	const nickname = input.answers.nickname || actor.name;
	const applicationId = new mongoose.Types.ObjectId();
	// Only positions with a candidacy are ever listed for player support.
	const listed = input.listed && isCandidatePosition(position);
	const candidateId = listed ? String(applicationId) : null;
	const ticket = await withTransaction(async (session) => {
		await assertNoneSentMeanwhile(actor.userId, session);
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
					listed,
					// A position with no candidacy (card designers) keeps no public pitch.
					pitch: isCandidatePosition(position) ? input.pitch : "",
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
	}, LOCK_TX);
	alertStaff({
		color: DISCORD_COLORS.created,
		description:
			input.pitch || input.answers.why || input.answers.concept || "",
		ticketNumber: ticket.number,
		title: `New ${title} Application #${ticket.number} (${nickname})`,
	});
	return { candidateId, number: ticket.number };
}

/**
 * Staff preview (#1360): the answers were already validated by the route like
 * a real submit; this only says whether the server would take it. Nothing is
 * stored, no ticket opens and nobody is alerted.
 */
export async function dryRunApplication(
	actor: Actor,
	position: StaffPosition,
	viewAs: ViewAs | null
): Promise<DryRunResult> {
	if (!isStaffRole(actor.role)) {
		throw supportForbidden("Only staff can preview the application form.");
	}
	const eligibility = await eligibilityFor(actor, position, viewAs);
	return { block: ineligibleReason(eligibility), eligibility, saved: false };
}

/** Back-compat wrapper for the legacy POST /applications/moderator body. */
export const submitModeratorApplication = (
	actor: Actor,
	input: StaffApplicationInput
) => submitStaffApplication(actor, "moderator", input);
