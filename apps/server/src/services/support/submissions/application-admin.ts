// Staff writes on staff applications (/admin/applications, #1363): add one
// on an applicant's behalf (it opens the conversation like the apply form would),
// edit it (status, position, public pitch, listing), delete it. Every write
// is in the staff log. Accepting a card designer stays the review action
// (./card-designer-review.ts): it gives the title. A status here records the
// decision; staff roles still change on the player's page. Nobody but root
// writes on their own application.
import { hasRole, type Role } from "@hype/auth/role-rank";
import {
	APPLICATION_STATUSES,
	type ApplicationCreateInput,
	type ApplicationDetail,
	type ApplicationStatus,
	type ApplicationUpdateInput,
	isDecidedApplicationStatus,
} from "@hype/contracts/admin-applications";
import {
	applicationCategory,
	isCandidatePosition,
	STAFF_POSITION_TITLES,
	type StaffPosition,
	SUPPORT_RULES,
} from "@hype/contracts/staff-applications";
import {
	StaffApplicationModel,
	StaffApplicationVoteModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../../admin/logs";
import { storeOfId } from "../cases";
import { SupportError, supportNotFound } from "../errors";
import type { ObjectIdType } from "../mongo";
import { openTicket } from "../tickets";
import {
	type ApplicationDoc,
	getApplication,
	loadApplicationDoc,
	positionOf,
} from "./application-list";

/** The role at the start of an application's subject. */
const SUBJECT_ROLE = /^.*? Application \(/;

const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

/** The index row's display type, as the apply form writes it. */
const typeOf = (position: StaffPosition, at: Date) =>
	`${STAFF_POSITION_TITLES[position]} Application (${MONTH_YEAR.format(at)})`;

/** The text of an application added by staff: who added it, and the answers. */
export const addedMessage = (staff: string, text: string) =>
	`#### Added by staff\n\n**Added by**: ${staff}, on the applicant's behalf\n\n**Application**\n\n${text}`;

/** Who writes on an application, with the role they have. */
type ApplicationActor = StaffActor & { role: Role };

export const ALREADY_DECIDED = {
	code: "ALREADY_DECIDED",
	status: 409,
} as const;

/** Accept and Decline never replace a decision somebody else just made. */
export const assertUndecided = (status: ApplicationDoc["status"]) => {
	const known = APPLICATION_STATUSES.find((s) => s === status);
	if (isDecidedApplicationStatus(known)) {
		throw new SupportError(
			ALREADY_DECIDED.status,
			ALREADY_DECIDED.code,
			"Somebody already decided this application. Reload the page to see it."
		);
	}
};

export const OWN_APPLICATION = {
	code: "OWN_APPLICATION",
	status: 403,
} as const;

/** Another staff member decides on a staff member's own application (#2184). */
function assertNotOwn(actor: ApplicationActor, applicantId: unknown): void {
	if (
		String(applicantId) === String(actor.id) &&
		!hasRole(actor.role, "root")
	) {
		throw new SupportError(
			OWN_APPLICATION.status,
			OWN_APPLICATION.code,
			"This is your own application. Another staff member has to change it."
		);
	}
}

/** POST /api/admin/applications: an application on the applicant's behalf. */
export async function createApplication(
	actor: ApplicationActor,
	input: ApplicationCreateInput
): Promise<ApplicationDetail> {
	const steamId = tryToSteamId64(input.steamId);
	const applicant = steamId
		? await UserModel.findOne({ steamId }, { name: 1, role: 1, steamId: 1 })
				.lean<{ _id: ObjectIdType; name?: string; role?: string }>()
				.exec()
		: null;
	if (!(applicant && steamId)) {
		throw supportNotFound("No player with this SteamID.");
	}
	assertNotOwn(actor, applicant._id);
	const name = applicant.name ?? "Unknown";
	const title = STAFF_POSITION_TITLES[input.position];
	const now = new Date();
	const id = await withTransaction(async (session) => {
		const ticket = await openTicket({
			actor: {
				name,
				role: applicant.role ?? "user",
				steamId,
				userId: String(applicant._id),
			},
			category: applicationCategory(input.position),
			message: addedMessage(actor.name, input.message),
			ref: { id: input.position, type: "application" },
			session,
			subject: `${title} Application (${name})`,
		});
		const [doc] = await StaffApplicationModel.create(
			[
				{
					addedBy: actor.id,
					createdAt: now,
					decidedAt: isDecidedApplicationStatus(input.status) ? now : undefined,
					listed: false,
					pitch: "",
					position: input.position,
					status:
						input.status && input.status !== "new" ? input.status : undefined,
					steamId,
					ticketId: ticket._id,
					type: typeOf(input.position, now),
					userId: applicant._id,
				},
			],
			{ session }
		);
		if (!doc) {
			throw new Error("application insert failed");
		}
		await logStaffAction(
			actor,
			`added ${title.toLowerCase()} application ${doc._id} for "${name}" <${steamId}>`,
			{ session }
		);
		return String(doc._id);
	});
	return await getApplication(id);
}

/** Fields that only follow another change, so an edit does not name them. */
const FOLLOWING_FIELDS = [
	"acceptedAt",
	"acceptedBy",
	"decidedAt",
	"supportClosesAt",
	"type",
];

/**
 * The candidate page shows nobody without an end date. One added by staff, or
 * from before that page, has none until it is listed; one that has a date
 * keeps it, so listing it again does not make the time longer.
 */
const supportWindow = (current: ApplicationDoc, listed: boolean) =>
	!listed || current.supportClosesAt
		? {}
		: {
				supportClosesAt: new Date(
					Date.now() + SUPPORT_RULES.windowDays * 86_400_000
				),
			};

/** A new decision starts its retention period; an undone one ends it. */
function decisionDate(current: ApplicationDoc, status: ApplicationStatus) {
	if (isDecidedApplicationStatus(status)) {
		return { decidedAt: new Date() };
	}
	return current.decidedAt ? { decidedAt: null } : {};
}

/**
 * Any other status than accepted takes back the accept of a card designer
 * (./card-designer-review.ts), so its panel follows and they can be accepted
 * again. The title stays: staff take it on the player's page.
 */
const acceptTakenBack = (current: ApplicationDoc, status: ApplicationStatus) =>
	current.acceptedAt && status !== "accepted"
		? { acceptedAt: null, acceptedBy: null }
		: {};

/** The `$set` of an edit and the names of the fields it changes. */
export function applicationChanges(
	current: ApplicationDoc,
	input: ApplicationUpdateInput
): { changed: string[]; set: Record<string, unknown> } {
	const set: Record<string, unknown> = {};
	const position = input.position ?? positionOf(current);
	if (input.status !== undefined && input.status !== current.status) {
		set.status = input.status;
		Object.assign(
			set,
			decisionDate(current, input.status),
			acceptTakenBack(current, input.status)
		);
	}
	if (input.position !== undefined && input.position !== positionOf(current)) {
		set.position = input.position;
		set.type = typeOf(
			input.position,
			current.createdAt ?? current._id.getTimestamp()
		);
	}
	if (input.pitch !== undefined && input.pitch !== (current.pitch ?? "")) {
		set.pitch = input.pitch;
	}
	const listed = input.listed ?? Boolean(current.listed);
	if (listed && !isCandidatePosition(position)) {
		if (input.listed) {
			throw new SupportError(
				400,
				"NOT_A_CANDIDACY",
				"Card designer applications are not listed for player support."
			);
		}
		// A move to a position without a candidacy takes it off the board.
		set.listed = false;
	} else if (input.listed !== undefined && listed !== Boolean(current.listed)) {
		set.listed = listed;
		Object.assign(set, supportWindow(current, listed));
	}
	const changed = Object.keys(set).filter(
		(key) => !FOLLOWING_FIELDS.includes(key)
	);
	return { changed, set };
}

/** PATCH /api/admin/applications/:id. */
export async function updateApplication(
	id: string,
	actor: ApplicationActor,
	input: ApplicationUpdateInput
): Promise<ApplicationDetail> {
	const current = await loadApplicationDoc(id);
	assertNotOwn(actor, current.userId);
	if (input.undecided) {
		assertUndecided(current.status);
	}
	const { changed, set } = applicationChanges(current, input);
	if (changed.length > 0) {
		const moved =
			typeof set.position === "string" ? (set.position as StaffPosition) : null;
		await withTransaction(async (session) => {
			const saved = await StaffApplicationModel.updateOne(
				{
					_id: current._id,
					...(input.undecided
						? { status: { $nin: ["accepted", "rejected"] } }
						: {}),
				},
				{ $set: set },
				{ session }
			);
			if (input.undecided && saved.matchedCount === 0) {
				assertUndecided("accepted");
			}
			if (moved) {
				// Its conversation follows: category, ref and subject name the position.
				const { records } = await storeOfId(current.ticketId, session);
				const thread = await records
					.findById(current.ticketId, { subject: 1 })
					.session(session)
					.lean<{ subject?: string }>()
					.exec();
				const title = STAFF_POSITION_TITLES[moved];
				await records.updateOne(
					{ _id: current.ticketId },
					{
						$set: {
							category: applicationCategory(moved),
							"ref.id": moved,
							"ref.type": "application",
							...(thread?.subject
								? {
										subject: thread.subject.replace(
											SUBJECT_ROLE,
											`${title} Application (`
										),
									}
								: {}),
						},
					},
					{ session }
				);
			}
			const what = changed
				.map((key) =>
					key === "status" || key === "position" ? `${key} ${set[key]}` : key
				)
				.join(", ");
			await logStaffAction(actor, `edited application ${id} (${what})`, {
				session,
			});
		});
	}
	return await getApplication(id);
}

/**
 * DELETE /api/admin/applications/:id: the application and its player
 * support go; its conversation stays, closed.
 */
export async function deleteApplication(
	id: string,
	actor: ApplicationActor,
	reason: string
): Promise<{ ok: true }> {
	const current = await loadApplicationDoc(id);
	assertNotOwn(actor, current.userId);
	const title = STAFF_POSITION_TITLES[positionOf(current)];
	await withTransaction(async (session) => {
		await StaffApplicationModel.deleteOne({ _id: current._id }, { session });
		await StaffApplicationVoteModel.deleteMany(
			{ applicationId: current._id },
			{ session }
		);
		const { records } = await storeOfId(current.ticketId, session);
		await records.updateOne(
			{ _id: current.ticketId, status: { $ne: TICKET_STATUS.closed } },
			{ $set: { status: TICKET_STATUS.closed } },
			{ session }
		);
		await logStaffAction(
			actor,
			`deleted ${title.toLowerCase()} application ${id} (${current.steamId ?? String(current.userId)}): ${reason}`,
			{ session }
		);
	});
	return { ok: true };
}
