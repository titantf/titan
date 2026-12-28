import type { Metadata } from "next";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SignInRequired } from "@/components/site/sign-in-required";
import { type CollectionView, collectionHref } from "@/config/collection-views";
import { apiGet } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

import { CardDesignerBanner } from "./card-designer-banner";
import { CollectionBook } from "./collection-book";
import { type CollectionTop, collectionTop } from "./collection-top";
import type { CollectionResponse } from "./types";
import { UserSearch } from "./user-search";

const TEXT: Record<
	CollectionView,
	{ about: string; signIn: string; title: string }
> = {
	book: {
		about: "Your collection book: every item you slotted into it.",
		signIn: "Sign in to fill your own collection book.",
		title: "Collection",
	},
	checklist: {
		about: "Your collection checklist: every item you own right now.",
		signIn: "Sign in to see your own checklist.",
		title: "Collection Checklist",
	},
};

/** The viewer's own collection is about nobody in particular: not indexed. */
export function ownCollectionMetadata(view: CollectionView): Metadata {
	return pageMetadata({
		description: TEXT[view].about,
		noindex: true,
		path: collectionHref(view),
		title: TEXT[view].title,
	});
}

/** The top of the viewer's own page; without it the browser reads all of it. */
const readTop = (view: CollectionView): Promise<CollectionTop | undefined> =>
	apiGet<CollectionResponse>("/api/inventory/collection/me", {
		counts: "0",
		view,
	}).then(collectionTop, () => undefined);

/** /collection and /collection/checklist: the viewer's own, or a player search. */
export async function OwnCollection({ view }: { view: CollectionView }) {
	const me = await getMe();
	const top = me ? await readTop(view) : undefined;
	return (
		<PageContainer>
			{me ? (
				<div className="space-y-6">
					<CollectionBook top={top} user="me" view={view} />
					<CardDesignerBanner />
					<UserSearch basePath="/collection" />
				</div>
			) : (
				<>
					<PageHeader
						description="Look up any player's collection book."
						title={TEXT[view].title}
					/>
					<div className="space-y-6">
						<CardDesignerBanner />
						<UserSearch basePath="/collection" />
						<SignInRequired
							callbackURL={collectionHref(view)}
							description={TEXT[view].signIn}
						/>
					</div>
				</>
			)}
		</PageContainer>
	);
}
