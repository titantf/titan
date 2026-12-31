// bun test apps/server/src/services/workshop/vote-edit-version.test.ts
// The owner and a moderator edit one vote at the same time (#6073).
import { beforeEach, expect, test } from "bun:test";
import { VoteModel, VoteOptionModel } from "@hype/db";

import {
	clearCollections,
	codeOf,
	makeUser,
	setupTestDb,
} from "../casino/test-helpers";
import type { Actor } from "./common";
import { player, seedVote, staffer } from "./vote-bet.fixtures";
import { getVoteDetail } from "./vote-queries";
import { castVote, updateVote, type VoteInput } from "./votes";

setupTestDb("vote-edit-version");
beforeEach(clearCollections);

const edit = (title: string, options = ["A", "B", "C"]): VoteInput => ({
	allowMultiple: false,
	allowVotingTickets: false,
	banner: "",
	description: "",
	endsAt: null,
	options,
	tags: [],
	title,
});

/** What the form gets when somebody opens it. */
const opened = async (id: string, actor: Actor): Promise<Date | null> => {
	const { editedAt } = (await getVoteDetail(id, actor)).vote;
	return editedAt ? new Date(editedAt) : null;
};

const textsOf = async (voteId: string) =>
	(await VoteOptionModel.find({ voteId }).sort({ position: 1 }).lean()).map(
		(row) => row.text
	);

test("an edit does not undo one that was saved while its form was open", async () => {
	const ann = await makeUser();
	const mod = staffer();
	const vote = await seedVote({ userId: ann.userId }, false);
	const seen = await opened(vote.id, player(ann));
	expect(seen).toBeNull();

	await updateVote(mod, vote.id, edit("Which map next?", ["D", "E"]), seen);
	expect(
		await codeOf(updateVote(player(ann), vote.id, edit("Old words"), seen))
	).toBe("CONFLICT");
	const stored = await VoteModel.findById(vote.id).lean();
	expect(stored?.title).toBe("Which map next?");
	expect(await textsOf(vote.id)).toEqual(["D", "E"]);

	// Opened again it saves, and the moderator's form is the old one now.
	const again = await opened(vote.id, player(ann));
	expect(again).not.toBeNull();
	await updateVote(player(ann), vote.id, edit("New words"), again);
	expect(await codeOf(updateVote(mod, vote.id, edit("Late"), again))).toBe(
		"CONFLICT"
	);
	expect((await VoteModel.findById(vote.id).lean())?.title).toBe("New words");
});

test("a view or a ballot is no edit", async () => {
	const ann = await makeUser();
	const bob = await makeUser();
	const vote = await seedVote({ userId: ann.userId }, false);
	const seen = await opened(vote.id, player(ann));
	await getVoteDetail(vote.id, player(bob));
	await castVote(player(bob), vote.id, { optionIds: [vote.a], ticket: false });
	await updateVote(player(ann), vote.id, edit("Which map, then?"), seen);
	expect((await VoteModel.findById(vote.id).lean())?.title).toBe(
		"Which map, then?"
	);
});

test("an edit that names no version saves, and counts as an edit", async () => {
	const ann = await makeUser();
	const vote = await seedVote({ userId: ann.userId }, false);
	await updateVote(player(ann), vote.id, edit("From an older page"));
	expect(await opened(vote.id, player(ann))).not.toBeNull();
	expect(
		await codeOf(updateVote(player(ann), vote.id, edit("Second tab"), null))
	).toBe("CONFLICT");
});
