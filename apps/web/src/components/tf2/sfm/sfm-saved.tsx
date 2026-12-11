"use client";

// The wardrobe's Saved list: the loadouts kept on the player's account, their
// own first, then the ones they saved from other players. Everything is read
// through the account's loadout lists (lib/tf2/loadouts). Signed out it asks
// to sign in; an account with nothing saved gets the ways to save one.

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import { LoadMore } from "@/components/market/use-cursor-list";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import type { LoadoutLink } from "../loadout-link";
import { payloadLoadout } from "../loadouts/loadout-payload";
import type { LoadoutSummary } from "../loadouts/loadout-queries";
import {
	pageItems,
	useMyLoadouts,
	useSavedLoadouts,
} from "../loadouts/loadout-queries";
import { BROWSE_HREF, BUILD_HREF } from "../loadouts/loadout-views";
import { sameLoadout } from "../recent-loadouts";
import { itemCount, LoadoutChoice } from "./sfm-loadout-choice";
import type { SavedLists } from "./sfm-saved-sample";
import { SAMPLE_SAVED } from "./sfm-saved-sample";

const NOTE = "rounded-lg bg-card p-3 text-sm";

type More = Parameters<typeof LoadMore>[0]["query"];

/** A list with nothing more to load: the shape while the account is read. */
const NO_MORE: More = {
	fetchNextPage: () => undefined,
	hasNextPage: false,
	isFetchingNextPage: false,
};

function SignIn() {
	const path = usePathname();
	const search = useSearchParams().toString();
	const back = search ? `${path}?${search}` : path;
	return (
		<div className={`${NOTE} space-y-2.5`}>
			<p>Sign in to dress the cast in the loadouts on your account.</p>
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl(back)} />}
				size="sm"
			>
				Sign in with Steam
			</Button>
		</div>
	);
}

function NothingSaved() {
	return (
		<div className={`${NOTE} space-y-2.5`}>
			<p>No loadouts on your account yet.</p>
			<div className="flex flex-wrap gap-1.5">
				<Button
					nativeButton={false}
					render={<Link href={BUILD_HREF as Route} prefetch={false} />}
					size="sm"
				>
					Make one
				</Button>
				<Button
					nativeButton={false}
					render={<Link href={BROWSE_HREF as Route} prefetch={false} />}
					size="sm"
					variant="secondary"
				>
					Browse loadouts
				</Button>
			</div>
		</div>
	);
}

function Group({
	byOthers,
	more,
	onWear,
	rows,
	title,
	worn,
}: {
	/** Rows made by other players: the line under the name says by whom. */
	byOthers: boolean;
	more: More;
	onWear: (link: LoadoutLink) => void;
	rows: readonly LoadoutSummary[];
	title: string;
	worn: LoadoutLink | null;
}) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<section aria-label={title} className="space-y-1.5">
			<h4 className="text-muted-foreground text-xs font-medium">{title}</h4>
			<ul className="grid gap-1.5">
				{rows.map((row) => {
					const link = payloadLoadout(row.payload, row.name);
					const by = byOthers && row.owner.name ? `by ${row.owner.name}` : "";
					return (
						<li key={row.id}>
							<LoadoutChoice
								detail={by ? `${itemCount(link)}, ${by}` : undefined}
								link={link}
								on={sameLoadout(worn, link)}
								onWear={onWear}
							/>
						</li>
					);
				})}
			</ul>
			<LoadMore query={more} />
		</section>
	);
}

function SavedSkeleton({
	lists,
	more = { mine: NO_MORE, saved: NO_MORE },
	onWear,
	worn,
}: {
	lists: SavedLists | null;
	more?: { mine: More; saved: More };
	onWear: (link: LoadoutLink) => void;
	worn: LoadoutLink | null;
}) {
	return (
		<SkeletonOf
			data={lists}
			label="Loading your loadouts"
			sample={SAMPLE_SAVED}
		>
			{(shown) => (
				<div className="max-h-64 space-y-3 overflow-y-auto pr-1">
					<Group
						byOthers={false}
						more={more.mine}
						onWear={onWear}
						rows={shown.mine}
						title="Yours"
						worn={worn}
					/>
					<Group
						byOthers
						more={more.saved}
						onWear={onWear}
						rows={shown.saved}
						title="Saved from others"
						worn={worn}
					/>
				</div>
			)}
		</SkeletonOf>
	);
}

function AccountLoadouts({
	onWear,
	worn,
}: {
	onWear: (link: LoadoutLink) => void;
	worn: LoadoutLink | null;
}) {
	const mine = useMyLoadouts();
	const saved = useSavedLoadouts();
	const failed = mine.error ?? saved.error;
	if (failed) {
		return (
			<QueryError
				error={failed}
				onRetry={() => {
					mine.refetch();
					saved.refetch();
				}}
				title="Couldn't load your loadouts"
			/>
		);
	}
	const lists: SavedLists | null =
		mine.data && saved.data
			? { mine: pageItems(mine.data), saved: pageItems(saved.data) }
			: null;
	if (lists && lists.mine.length === 0 && lists.saved.length === 0) {
		return <NothingSaved />;
	}
	return (
		<SavedSkeleton
			lists={lists}
			more={{ mine, saved }}
			onWear={onWear}
			worn={worn}
		/>
	);
}

/** Saved, one of the wardrobe's sources. */
export function SfmSaved({
	onWear,
	worn,
}: {
	onWear: (link: LoadoutLink) => void;
	worn: LoadoutLink | null;
}) {
	const me = useMe();
	if (me.data === null) {
		return <SignIn />;
	}
	if (!me.data) {
		// Still reading who is signed in: the list's skeleton, no request yet.
		return <SavedSkeleton lists={null} onWear={onWear} worn={worn} />;
	}
	return <AccountLoadouts onWear={onWear} worn={worn} />;
}
