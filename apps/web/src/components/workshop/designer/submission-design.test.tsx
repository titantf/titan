/// <reference types="bun" />

// Staff vote on a designed item from what its card draws (#2002): every kind
// of the Item Designer has a picture and a preview or a player, so no item is
// ever only a name and two buttons.
import { describe, expect, test } from "bun:test";
import { isDeathRagdollLook } from "@hype/contracts/death-ragdolls";
import { isSoundKind } from "@hype/contracts/workshop-designer";
import type { WorkshopDesignView } from "@hype/contracts/workshop-designs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { placementQuery } from "../destination-picker";
import { publishQuery } from "../publish-query";
import type { WorkshopDetail } from "../types";
import { SAMPLE_DESIGNS, TAG_WORDS } from "./design-fixtures";
import { DesignPreview } from "./design-preview";
import { SubmissionDesign } from "./submission-design";

const BLANK: Omit<WorkshopDesignView, "kind"> = {
	audio: null,
	color: "",
	dyeBlu: "",
	dyeRed: "",
	gradient: "",
	look: "",
	picture: "",
	soundName: "",
	tagAfterName: false,
	tagText: "",
};
const NO_PICTURE = "There is no picture yet.";
const NO_SOUND = "This submission has no sound attached.";
const BY_HAND = "Add it to the game by hand";
const CODE = /#[0-9a-f]{6}Unkillable/i;

const nothing = () => undefined;

const html = (node: ReactNode, client = new QueryClient()) =>
	renderToStaticMarkup(
		<QueryClientProvider client={client}>{node}</QueryClientProvider>
	);

/** Only the parts of the page's answer that the design reads. */
const detailOf = (design: WorkshopDesignView, label: string) =>
	({
		design,
		submission: {
			author: { name: "Scout" },
			id: "65f000000000000000000001",
			itemName: `${label} of the test`,
			itemRarity: "Rare",
			result: "pending",
		},
	}) as unknown as WorkshopDetail;

const shown = (design: WorkshopDesignView, label = "Item") =>
	html(
		<SubmissionDesign detail={detailOf(design, label)} onChanged={nothing} />
	);

describe("a designed item on the card staff vote on", () => {
	for (const { design, kind } of SAMPLE_DESIGNS) {
		const view: WorkshopDesignView = { ...BLANK, ...design };

		test(`${kind.label}: its card and how it looks or sounds`, () => {
			const page = shown(view, kind.label);
			expect(page).toContain(kind.label);
			if (isSoundKind(kind)) {
				// Its preview is the player; without a file staff read why.
				expect(page).toContain(NO_SOUND);
				return;
			}
			expect(page).not.toContain(NO_SOUND);
			expect(
				html(<DesignPreview kind={kind} playerName="Scout" values={view} />)
			).not.toBe("");
		});
	}

	test("a trail, an emote and a badge show their picture (#1630)", () => {
		const picture = "https://media.example.test/uploads/sample.webp";
		const kinds = SAMPLE_DESIGNS.filter(({ kind }) => kind.needs === "picture");
		expect(kinds.map(({ kind }) => kind.id)).toEqual([
			"trail",
			"emote",
			"badge",
		]);
		for (const { design } of kinds) {
			const page = shown({ ...BLANK, ...design, picture });
			expect(page).toContain(`src="${picture}"`);
			expect(page).not.toContain(NO_PICTURE);
			expect(shown({ ...BLANK, kind: design.kind })).toContain(NO_PICTURE);
		}
	});

	test("a Name Tag reads without its colour codes", () => {
		const tag = SAMPLE_DESIGNS.find(({ kind }) => kind.needs === "tag");
		const page = shown({ ...BLANK, kind: "name-tag", ...tag?.design });
		expect(page).toContain(TAG_WORDS);
		expect(page).not.toMatch(CODE);
	});

	test("staff read about work by hand only for a sound the job never had (#4234)", () => {
		const sound = SAMPLE_DESIGNS.find(({ kind }) => isSoundKind(kind));
		const detail = detailOf(
			{ ...BLANK, kind: "battle-call", ...sound?.design },
			"Sound"
		);
		const { id } = detail.submission;
		const accepted = {
			...detail,
			submission: { ...detail.submission, result: "accepted" },
		} as WorkshopDetail;
		const page = (exists?: boolean) => {
			const client = new QueryClient();
			client.setQueryData(ME_QUERY_KEY, { user: { role: "admin" } });
			client.setQueryData(placementQuery(id, "accepted").queryKey, {
				itemId: "65f000000000000000000002",
			});
			if (exists !== undefined) {
				client.setQueryData(publishQuery(id, "accepted").queryKey, { exists });
			}
			return html(
				<SubmissionDesign detail={accepted} onChanged={nothing} />,
				client
			);
		};
		expect(page(false)).toContain(BY_HAND);
		expect(page(true)).not.toContain(BY_HAND);
		// Not known yet: nothing is said.
		expect(page()).not.toContain(BY_HAND);
	});

	test("the sample Death Ragdoll is a look the game knows", () => {
		const doll = SAMPLE_DESIGNS.find(({ kind }) => kind.needs === "ragdoll");
		expect(isDeathRagdollLook(doll?.design.look)).toBe(true);
	});
});
