import type { PetBookResponse } from "@hype/contracts/pets/api";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { petBookHref } from "@/config/collection-views";
import { ApiError, apiGet, isMalformedRef } from "@/lib/api";
import { ownerIsOpen, ownerName } from "@/lib/og/inventory-model";
import { describe, pageMetadata } from "@/lib/seo";
import { count, plural } from "@/lib/seo-schema-social";

/**
 * The book for the metadata and the 404 (one request per render; the tab
 * itself reads in the browser). Null: it can't be shown, and the tab says why.
 */
const read = cache(
	async (user: string): Promise<PetBookResponse | "missing" | null> => {
		try {
			return await apiGet<PetBookResponse>(
				`/api/pets/book/${encodeURIComponent(user)}`
			);
		} catch (error) {
			return error instanceof ApiError &&
				(error.status === 404 || isMalformedRef(error))
				? "missing"
				: null;
		}
	}
);

/** What the page says without naming what is in it. */
const PLAIN_LINE = "A player's pet book on titan.tf.";

/** Title, description and address of a player's pet book. */
export async function playerPetBookMetadata(user: string): Promise<Metadata> {
	const book = await read(user);
	if (book === "missing") {
		notFound();
	}
	if (!book) {
		return pageMetadata({
			description: PLAIN_LINE,
			image: null,
			noindex: true,
			path: petBookHref(user),
			title: "Pet Book",
		});
	}
	const { owner, species } = book;
	const name = ownerName(owner);
	const found = species.filter((entry) => entry.found).length;
	// A private or banned player's pets stay out of search and previews.
	const open = await ownerIsOpen(owner);
	return pageMetadata({
		description: open
			? describe(
					`${name}'s pet book on titan.tf: ${count(found)} of ${plural(species.length, "species", "species")} found.`
				)
			: PLAIN_LINE,
		image: null,
		// An empty book has nothing to find.
		noindex: !open || found === 0,
		path: petBookHref(owner.steamId),
		title: `${name} · Pet Book`,
	});
}
