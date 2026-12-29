/// <reference types="bun" />

// What saving a Mission Maker draft does when the account's mission is not
// what the draft was made from: changed elsewhere, deleted, or half copied.
import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";
import { newMission } from "@/lib/mvm/mission";

import {
	type MissionDetail,
	type MissionPayload,
	remoteOf,
} from "./mission-account";
import { type Draft, hasUnsavedChanges } from "./mission-drafts";
import { sendDraft } from "./mission-save";

const ME = "me";
const file = (pop: string): MissionPayload => ({
	map: "mvm_decoy",
	needsRafmod: false,
	pop,
	schemaVersion: 1,
	waves: 1,
});
const saved = (pop: string, { owner = ME, slug = "one" } = {}): MissionDetail =>
	({
		createdAt: "2026-07-01T12:00:00.000Z",
		forkedFrom: null,
		id: slug,
		name: "Night",
		owner: { avatar: null, id: owner, name: owner },
		payload: file(pop),
		saveCount: 0,
		saved: false,
		slug,
		updatedAt: "2026-07-01T12:00:00.000Z",
		visibility: "private",
	}) as unknown as MissionDetail;

/** A draft of `from`, edited since. */
const draftOf = (from?: MissionDetail): Draft => ({
	id: "draft",
	mission: { ...newMission(), name: "Night" },
	remote: from && remoteOf(from, 1),
	updatedAt: 2,
});

/** An account that holds `now`, and the calls it got. */
function account(now: MissionDetail | null, failing: string[] = []) {
	const calls: string[] = [];
	const answer = (call: string, detail: MissionDetail | null) => {
		calls.push(call);
		if (!detail) {
			return Promise.reject(new ApiError(404, "NOT_FOUND", "Gone"));
		}
		return failing.includes(call)
			? Promise.reject(new ApiError(503, "HTTP_503", "Busy"))
			: Promise.resolve(detail);
	};
	return {
		calls,
		createMission: () => answer("create", saved("mine", { slug: "new" })),
		forkMission: () => answer("fork", now && saved("old", { slug: "copy" })),
		getMission: () => answer("get", now),
		updateMission: (slug: string) =>
			answer(`update ${slug}`, now && saved("mine", { slug })),
	};
}

const send = async (
	draft: Draft,
	api: ReturnType<typeof account>,
	onCopied: (copy: MissionDetail) => void = () => undefined
) => {
	const save = {
		draft,
		onCopied,
		viewerId: ME,
		visibility: "private",
	} as const;
	const { as, detail } = await sendDraft(save, file("mine"), api);
	return [as, detail.slug];
};

describe("saving a draft", () => {
	test("goes over the mission it was made from", async () => {
		const api = account(saved("old"));
		expect(await send(draftOf(saved("old")), api)).toEqual(["changed", "one"]);
		expect(api.calls).toEqual(["get", "update one"]);
	});

	test("never goes over what another device saved since", async () => {
		const api = account(saved("newer"));
		expect(await send(draftOf(saved("old")), api)).toEqual(["apart", "new"]);
		expect(api.calls).toEqual(["get", "create"]);
	});

	test("sent again after a lost answer, it is no change by others", async () => {
		const api = account(saved("mine"));
		expect(await send(draftOf(saved("old")), api)).toEqual(["changed", "one"]);
	});

	test("makes a new mission when the saved one is deleted", async () => {
		expect(await send(draftOf(saved("old")), account(null))).toEqual([
			"remade",
			"new",
		]);
		const theirs = draftOf(saved("old", { owner: "other" }));
		expect(await send(theirs, account(null))).toEqual(["copied", "new"]);
	});

	test("a copy that got no changes yet is the draft's from then on", async () => {
		const theirs = saved("old", { owner: "other" });
		const api = account(theirs, ["update copy"]);
		const draft = draftOf(theirs);
		const copies: MissionDetail[] = [];
		await expect(send(draft, api, (made) => copies.push(made))).rejects.toThrow(
			"Busy"
		);
		expect(copies.map(({ slug }) => slug)).toEqual(["copy"]);

		const [copy] = copies;
		const linked = { ...draft, remote: copy && remoteOf(copy, 0) };
		expect(hasUnsavedChanges(linked)).toBe(true);
		const next = account(saved("old", { slug: "copy" }));
		expect(await send(linked, next)).toEqual(["changed", "copy"]);
	});
});
