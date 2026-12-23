// The Workshop contracts (#1003) linked to an event (#1148): who may link
// which, and which of them a viewer sees. A contract is its author's: hosts
// link their own, staff link any. Linking never moves money: the author paid
// when they posted the contract. Plus the contracts of a player's past events,
// which the form offers to copy.
import type { PastEventContractsResult } from "@hype/contracts/events";
import type { PlayerContractSummary } from "@hype/contracts/player-contracts";
import { EventModel, mongoose, PlayerContractModel } from "@hype/db";

import { type PlayerContractDoc, toSummaries } from "../player-contracts/dto";
import {
	type Actor,
	EventError,
	type EventLean,
	isStaff,
	mineFilter,
} from "./access";
import { campaignForEdit } from "./campaign";
import type { ObjectIdT, Session } from "./types";

/** Only these can be added: a closed contract has nothing left to play for. */
const LINKABLE = new Set(["live", "pending"]);
/** What everyone sees on the event page (as on the contract's own page). */
const PUBLIC = new Set(["ended", "live"]);
/** Past events offered to copy a contract from. */
const PAST_EVENTS_MAX = 20;

async function contractsById(
	ids: (ObjectIdT | string)[],
	session?: Session
): Promise<Map<string, PlayerContractDoc>> {
	const found = await PlayerContractModel.find({ _id: { $in: ids } })
		.session(session ?? null)
		.lean<PlayerContractDoc[]>();
	return new Map(found.map((pc) => [String(pc._id), pc]));
}

/**
 * The contracts the event links after a save. `requested` left out keeps
 * `current` (an older client's edit). Contracts already on the event may
 * stay whoever added them; each new one must be the actor's own (staff: any)
 * and still open. Another player's contract and one that does not exist get
 * the same answer, so nobody can probe for private contracts.
 */
export async function linkedContractIds(
	actor: Actor,
	requested: string[] | undefined,
	current: ObjectIdT[],
	session?: Session
): Promise<ObjectIdT[]> {
	if (!requested) {
		return current;
	}
	const ids = [...new Set(requested.map((id) => id.toLowerCase()))];
	const linked = new Set(current.map(String));
	const added = ids.filter((id) => !linked.has(id));
	if (added.length > 0) {
		const byId = await contractsById(added, session);
		const staff = isStaff(actor);
		for (const id of added) {
			const pc = byId.get(id);
			if (!(staff || (pc && String(pc.authorId) === actor.userId))) {
				throw new EventError(
					"FORBIDDEN",
					"You can only add contracts you made yourself"
				);
			}
			if (!pc) {
				throw new EventError("NOT_FOUND", "That contract does not exist");
			}
			if (!LINKABLE.has(pc.status)) {
				throw new EventError(
					"INVALID_STATE",
					`"${pc.name}" is closed, so it cannot be added to an event`
				);
			}
		}
	}
	return ids.map((id) => new mongoose.Types.ObjectId(id));
}

/**
 * The linked contracts `viewer` may see, in the order they were added: live
 * and ended ones for everyone, one that waits for review for its author and
 * staff only. `form` (the edit form) also lists the author's (staff: all)
 * closed ones, so they can be taken off.
 */
export async function eventContracts(
	ids: ObjectIdT[] | null | undefined,
	viewer: Actor | null,
	form = false
): Promise<PlayerContractSummary[]> {
	if (!ids || ids.length === 0) {
		return [];
	}
	const byId = await contractsById(ids);
	const seen = ids.flatMap((id) => {
		const pc = byId.get(String(id));
		if (!pc) {
			return [];
		}
		const privileged =
			isStaff(viewer) || (!!viewer && String(pc.authorId) === viewer.userId);
		const visible =
			PUBLIC.has(pc.status) ||
			(privileged && (form || pc.status === "pending"));
		return visible ? [pc] : [];
	});
	return await toSummaries(seen, new Date());
}

/**
 * The player's own events (co-hosted ones too) that have started and had
 * contracts, the latest first. Each comes with its own campaign (#1495) and the
 * linked contracts they may see (as in the edit form: their own closed ones
 * too, never another player's hidden one). An event with none to show is left
 * out, and so is a deleted one.
 */
export async function pastEventContracts(
	viewer: Actor,
	now = new Date()
): Promise<PastEventContractsResult> {
	const filter: Record<string, unknown> = {
		$and: [
			mineFilter(viewer.userId),
			{
				$or: [
					{ "contractIds.0": { $exists: true } },
					{ challengeSetId: { $ne: null } },
				],
			},
		],
		deleted: false,
		startAt: { $lte: now },
	};
	const events = await EventModel.find(filter, {
		challengeSetId: 1,
		contractIds: 1,
		startAt: 1,
		title: 1,
	})
		.sort({ startAt: -1, _id: -1 })
		.limit(PAST_EVENTS_MAX)
		.lean<
			Pick<
				EventLean,
				"_id" | "challengeSetId" | "contractIds" | "startAt" | "title"
			>[]
		>();
	const ids = events.flatMap((e) => e.contractIds ?? []);
	const unique = [...new Map(ids.map((id) => [String(id), id])).values()];
	const [seen, campaigns] = await Promise.all([
		eventContracts(unique, viewer, true),
		Promise.all(events.map((e) => campaignForEdit(e, viewer))),
	]);
	const byId = new Map(seen.map((contract) => [contract.id, contract]));
	const items = events.map((e, i) => ({
		campaign: campaigns[i] ?? null,
		contracts: (e.contractIds ?? []).flatMap(
			(id) => byId.get(String(id)) ?? []
		),
		id: String(e._id),
		startAt: e.startAt.toISOString(),
		title: e.title,
	}));
	return { items: items.filter((e) => e.campaign || e.contracts.length > 0) };
}
