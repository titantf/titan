import type { PetBookResponse } from "@hype/contracts/pets/api";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageContainer } from "@/components/site/page-header";
import { collectionHref, petBookHref } from "@/config/collection-views";
import { ApiError, apiGet, isMalformedRef } from "@/lib/api";
import { ownerIsOpen, ownerName } from "@/lib/og/inventory-model";
import { describe, pageMetadata } from "@/lib/seo";
import { count, plural } from "@/lib/seo-schema-social";

import { PetBook } from "./pet-book";

/**
 * The book for the metadata, the crumbs and the 404 (one request per render;
 * the page itself reads in the browser). Null: it can't be shown, and the page
 * says why.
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
		// "me" is whoever looks, and an empty book has nothing to find.
		noindex: !open || user === "me" || found === 0,
		path: petBookHref(owner.steamId),
		title: `${name} · Pet Book`,
	});
}

/** A player's pet book, for its page. */
export async function PlayerPetBook({ user }: { user: string }) {
	const book = await read(user);
	if (book === "missing") {
		notFound();
	}
	const owner = book?.owner ?? null;
	const id = owner?.steamId ?? user;
	return (
		<PageContainer>
			<JsonLd
				data={breadcrumbList([
					...(owner
						? [{ name: ownerName(owner), path: `/u/${owner.steamId}` }]
						: []),
					{ name: "Collection", path: collectionHref("book", id) },
					{ name: "Pet Book", path: petBookHref(id) },
				])}
			/>
			<PetBook user={user} />
		</PageContainer>
	);
}
