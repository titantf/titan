// What the staff vote does for each kind of thing from the Workshop: what
// goes live, why it can't yet, and what accepting or declining it changes.
// Accept and decline run in the transaction of the vote that decides it; the
// one named as `actor` cast that vote.
import { DomainError } from "@hype/contracts/errors";
import {
	diffStaffItem,
	formatStaffItemValue,
	STAFF_ITEM_FIELD_BY_KEY,
	type StaffItemFieldKey,
	type StaffItemValues,
} from "@hype/contracts/staff-item-registry";
import type { StaffItemSaveInput } from "@hype/contracts/staff-items";
import { MISSION_TIER_LABELS } from "@hype/contracts/staff-map-pools";
import { missionTargetKey } from "@hype/contracts/staff-mission-pools";
import type {
	WorkshopReviewDetail,
	WorkshopReviewKind,
	WorkshopReviewLine,
} from "@hype/contracts/workshop-reviews";
import { tagPlainText } from "@hype/contracts/workshop-tags";
import {
	BalanceSuggestionModel,
	type mongoose,
	type StoredWorkshopMission,
	WorkshopSubmissionModel,
} from "@hype/db";

import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	acceptBalance,
	type BalanceProposal,
	describeBalance,
} from "../balance/staff-changes";
import {
	acceptSuggestion,
	declineByVote as declineSuggestionByVote,
	suggestionProposal,
} from "../balance/suggestion-decisions";
import type { SuggestionDoc } from "../balance/suggestions";
import {
	type ItemActor,
	invalidateItemCaches,
} from "../inventory/staff-items/audit";
import { checkNewStaffItem } from "../inventory/staff-items/mutations";
import type { SubmissionDoc } from "../inventory/staff-items/submission";
import {
	acceptWorkshopSubmission,
	itemToMake,
	planWorkshopItem,
	type WorkshopListingPlan,
} from "../inventory/staff-items/workshop-accept";
import { planItemUpdate } from "../inventory/staff-items/workshop-accept-again";
import { targetNames } from "../servers/mission-pools/add";
import {
	acceptMission,
	declineMission,
	type MissionProposal,
} from "../servers/mission-submissions/decide";
import { declineByVote } from "../workshop/submissions";
import type { ReviewRow } from "./store";

type Session = mongoose.ClientSession;

/** Everything about the vote's subject that its page shows. */
export type ReviewSubject = Pick<
	WorkshopReviewDetail,
	"blocked" | "edits" | "lines" | "note" | "playerVote"
>;

interface KindHandler {
	accept: (row: ReviewRow, actor: ItemActor, session: Session) => Promise<void>;
	/** After the commit of an accept. */
	afterAccept?: () => void;
	decline: (
		row: ReviewRow,
		actor: ItemActor,
		reason: string,
		session: Session
	) => Promise<void>;
	describe: (row: ReviewRow) => Promise<ReviewSubject>;
	href: (row: Pick<ReviewRow, "proposal" | "subjectId">) => string | null;
}

const NOTHING: ReviewSubject = {
	blocked: null,
	edits: [],
	lines: [],
	note: null,
	playerVote: null,
};

const GONE: ReviewSubject = {
	...NOTHING,
	blocked: "It does not exist any more.",
};

const line = (
	label: string,
	value: string,
	before: string | null = null
): WorkshopReviewLine => ({ before, label, value });

/** The message of an error staff can do something about; others are thrown. */
function problemOf(error: unknown): string {
	if (error instanceof DomainError) {
		return error.message;
	}
	throw error;
}

const logAs = (actor: StaffActor) => (text: string, session: Session) =>
	logStaffAction(actor, text, { session });

/* ------------------------------ submissions ------------------------------ */

interface SubmissionProposal {
	item: StaffItemSaveInput;
}

const itemValuesOf = (row: ReviewRow): StaffItemSaveInput | null =>
	(row.proposal as SubmissionProposal | null)?.item ?? null;

/** Always shown; the other fields only when staff changed them. */
const ITEM_FIELDS: readonly StaffItemFieldKey[] = [
	"name",
	"type",
	"quality",
	"price",
];

/** The price outside the Shop: an offer in the Supply Store. */
function offerPrice({ placement, resolved }: WorkshopListingPlan["plan"]) {
	if (resolved.destination.kind !== "supply") {
		return [];
	}
	const price = Math.max(1, placement.price);
	return [
		line(
			"Supply Store price",
			placement.currency === "gems"
				? `${price.toLocaleString("en-US")} gems`
				: `${formatStaffItemValue("price", price)} credits`
		),
	];
}

/** A value as staff read it: a Name Tag's name without its colour codes. */
const readable = (
	key: StaffItemFieldKey,
	value: boolean | number | string
): string => {
	const text = formatStaffItemValue(key, value);
	return key === "name" ? tagPlainText(text) : text;
};

/**
 * The store item it becomes, and what differs from what was sent in: staff's
 * changes, and the quality of the chest it goes to.
 */
function itemLines(
	{ input, plan, submitted }: WorkshopListingPlan,
	fromStaff: StaffItemSaveInput | null
): WorkshopReviewLine[] {
	const made: StaffItemValues = fromStaff
		? checkNewStaffItem({ isRoot: true }, input).after
		: plan.values;
	const changed = new Map(
		submitted
			? diffStaffItem({ ...submitted, price: plan.values.price }, made).map(
					({ before, field }) => [field, readable(field, before)]
				)
			: []
	);
	return [
		line("Goes to", plan.resolved.destination.label),
		...offerPrice(plan),
		...[...new Set([...ITEM_FIELDS, ...changed.keys()])].map((key) =>
			line(
				STAFF_ITEM_FIELD_BY_KEY[key].label,
				readable(key, made[key]),
				changed.get(key) ?? null
			)
		),
	];
}

/** Its store item is there already: what accepting it again changes (#6579). */
async function describeAgain(
	row: ReviewRow,
	about: ReviewSubject
): Promise<ReviewSubject> {
	try {
		const update = await planItemUpdate(
			String(row.subjectId),
			itemValuesOf(row)
		);
		const changed = (update?.changes ?? []).map(({ after, before, field }) =>
			line(
				STAFF_ITEM_FIELD_BY_KEY[field].label,
				readable(field, after),
				readable(field, before)
			)
		);
		return { ...about, lines: [...about.lines, ...changed] };
	} catch (error) {
		return { ...about, blocked: problemOf(error) };
	}
}

async function describeSubmission(row: ReviewRow): Promise<ReviewSubject> {
	const doc = await WorkshopSubmissionModel.findById(row.subjectId).lean<
		SubmissionDoc & { ratingNo?: number; ratingYes?: number }
	>();
	if (!doc) {
		return GONE;
	}
	const about: ReviewSubject = {
		...NOTHING,
		lines: [line("Kind", doc.type ?? "Other")],
		playerVote: { down: doc.ratingNo ?? 0, up: doc.ratingYes ?? 0 },
	};
	const item =
		row.status === "open" ? await itemToMake(String(row.subjectId)) : null;
	if (!item) {
		return row.status === "open" && doc.type === "Item"
			? await describeAgain(row, about)
			: about;
	}
	const fromStaff = itemValuesOf(row);
	try {
		const listing = await planWorkshopItem(item, fromStaff);
		return { ...about, lines: itemLines(listing, fromStaff) };
	} catch (error) {
		return { ...about, blocked: problemOf(error) };
	}
}

const submissions: KindHandler = {
	accept: (row, actor, session) =>
		acceptWorkshopSubmission(
			actor,
			String(row.subjectId),
			itemValuesOf(row),
			session
		),
	afterAccept: invalidateItemCaches,
	decline: (row, actor, reason, session) =>
		declineByVote(
			{ id: actor.id, role: actor.role, steamId: actor.steamId ?? null },
			String(row.subjectId),
			reason,
			session
		),
	describe: describeSubmission,
	href: (row) => `/workshop/${String(row.subjectId)}`,
};

/* -------------------------------- missions ------------------------------- */

interface MissionDoc {
	mission?: Pick<
		StoredWorkshopMission,
		"map" | "missionName" | "version" | "waveCount"
	>;
	ratingNo?: number;
	ratingYes?: number;
}

const missionProposalOf = (row: ReviewRow) =>
	(row.proposal as MissionProposal | null) ?? null;

const NO_TARGETS =
	"An admin has to pick the servers and the difficulty on the mission's page first.";

async function describeMission(row: ReviewRow): Promise<ReviewSubject> {
	const doc = await WorkshopSubmissionModel.findById(row.subjectId)
		.select({ mission: 1, ratingNo: 1, ratingYes: 1 })
		.lean<MissionDoc>();
	if (!doc?.mission) {
		return GONE;
	}
	const about: ReviewSubject = {
		...NOTHING,
		lines: [
			line("File", doc.mission.missionName),
			line("Map", doc.mission.map),
			line("Waves", String(doc.mission.waveCount)),
		],
		playerVote: { down: doc.ratingNo ?? 0, up: doc.ratingYes ?? 0 },
	};
	const proposal = missionProposalOf(row);
	if (!proposal) {
		return { ...about, blocked: row.status === "open" ? NO_TARGETS : null };
	}
	about.lines.push(line("Difficulty", MISSION_TIER_LABELS[proposal.tier]));
	try {
		const names = await targetNames(proposal.targets);
		about.lines.push(
			line(
				"Plays on",
				proposal.targets
					.map((target) => names.get(missionTargetKey(target)) ?? "Unknown")
					.join(", ")
			)
		);
		return about;
	} catch (error) {
		const problem = problemOf(error);
		return { ...about, blocked: row.status === "open" ? problem : null };
	}
}

async function acceptMissionReview(
	row: ReviewRow,
	actor: ItemActor,
	session: Session
): Promise<void> {
	const proposal = missionProposalOf(row);
	if (!proposal) {
		throw new DomainError(409, "REVIEW_BLOCKED", NO_TARGETS);
	}
	// The version its voters saw: a newer one cleared their votes.
	const doc = await WorkshopSubmissionModel.findById(row.subjectId)
		.select({ "mission.version": 1 })
		.session(session)
		.lean<MissionDoc>();
	await acceptMission(
		actor,
		{
			id: String(row.subjectId),
			targets: proposal.targets,
			tier: proposal.tier,
			version: doc?.mission?.version ?? proposal.version,
		},
		session
	);
}

const missions: KindHandler = {
	accept: acceptMissionReview,
	decline: (row, actor, reason, session) =>
		declineMission(actor, { id: String(row.subjectId), reason }, session),
	describe: describeMission,
	href: (row) => `/admin/mission-submissions/${String(row.subjectId)}`,
};

/* -------------------------------- balance -------------------------------- */

const balanceProposalOf = (row: Pick<ReviewRow, "proposal">) =>
	(row.proposal as BalanceProposal | null) ?? null;

const suggestions: KindHandler = {
	accept: (row, actor, session) =>
		acceptSuggestion(
			String(row.subjectId),
			balanceProposalOf(row),
			{ log: logAs(actor), staffId: actor.id },
			session
		),
	decline: (row, actor, reason, session) =>
		declineSuggestionByVote(String(row.subjectId), actor.id, reason, session),
	describe: async (row) => {
		const doc = await BalanceSuggestionModel.findById(
			row.subjectId
		).lean<SuggestionDoc>();
		if (!doc) {
			return GONE;
		}
		const proposal = suggestionProposal(doc, balanceProposalOf(row));
		return {
			...(await describeBalance(proposal, row.status === "open")),
			note: doc.reason || null,
			playerVote: { down: doc.downvotes, up: doc.upvotes },
		};
	},
	href: (row) => `/workshop/balance/${String(row.subjectId)}`,
};

const balanceChanges: KindHandler = {
	accept: async (row, actor, session) => {
		const proposal = balanceProposalOf(row);
		if (!proposal) {
			throw new DomainError(409, "REVIEW_BLOCKED", GONE.blocked ?? undefined);
		}
		await acceptBalance(
			proposal,
			String(row.creatorId ?? actor.id),
			logAs(actor),
			session
		);
	},
	// Nothing waits anywhere else: closing the vote is all.
	decline: () => Promise.resolve(),
	describe: async (row) => {
		const proposal = balanceProposalOf(row);
		if (!proposal) {
			return GONE;
		}
		return {
			...NOTHING,
			...(await describeBalance(proposal, row.status === "open")),
			note: proposal.note || null,
		};
	},
	href: (row) => {
		const proposal = balanceProposalOf(row);
		return proposal ? `/admin/servers/balance/${proposal.list}` : null;
	},
};

export const REVIEW_KINDS: Record<WorkshopReviewKind, KindHandler> = {
	balance: balanceChanges,
	mission: missions,
	submission: submissions,
	suggestion: suggestions,
};
