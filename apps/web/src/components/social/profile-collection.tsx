"use client";

// The Collection tab of a profile (#3638): the player's collection book, their
// checklist, their pet book and their MvM Book, each with an address of its own below the tab.
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { CollectionBook } from "@/components/inventory/collection-book";
import { PetBook } from "@/components/pets/pet-book";
import { FilterChipLink } from "@/components/site/filter-chip";
import {
	COLLECTION_PAGES,
	type CollectionPage,
	collectionPageHref,
	collectionPageOf,
} from "@/config/collection-views";
import { isPlainClick } from "@/lib/plain-click";

import type { ProfileFirst } from "./profile-first";

/* Few profiles are opened on it, and it brings every map card with it. */
const MissionBookView = dynamic(() =>
	import("@/components/stats/mission-book/mission-book").then(
		(m) => m.MissionBookView
	)
);

/** Book, checklist, pets or MvM: a plain click switches in place, as the tabs do. */
function CollectionSwitch({
	page,
	steamId,
}: {
	page: CollectionPage;
	steamId: string;
}) {
	return (
		<nav aria-label="Collection" className="flex flex-wrap gap-2">
			{COLLECTION_PAGES.map(({ id, tab }) => {
				const href = collectionPageHref(id, steamId);
				return (
					<FilterChipLink
						active={id === page}
						href={href}
						key={id}
						onClick={(event) => {
							if (!isPlainClick(event)) {
								return;
							}
							event.preventDefault();
							if (id !== page) {
								window.history.pushState(null, "", href);
							}
						}}
					>
						{tab}
					</FilterChipLink>
				);
			})}
		</nav>
	);
}

export function ProfileCollection({
	first,
	steamId,
}: {
	/** What the server read, for the view the page opened on. */
	first: ProfileFirst["collection"];
	steamId: string;
}) {
	const page = collectionPageOf(usePathname());
	const views = <CollectionSwitch page={page} steamId={steamId} />;
	if (page === "mvm") {
		return <MissionBookView user={steamId} views={views} />;
	}
	return page === "pets" ? (
		<PetBook user={steamId} views={views} />
	) : (
		<CollectionBook
			key={page}
			top={first?.view === page ? first.top : undefined}
			user={steamId}
			view={page}
			views={views}
		/>
	);
}
