"use client";

// Your own wishlist on your profile (#4987).
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { HeartIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { QueryError } from "@/components/site/query-state";
import { profileHref } from "@/config/profile-pages";

import { OwnWishRows } from "./own-wish-rows";
import { AskAudience, OwnWishTools } from "./own-wish-tools";
import { useOwnWishlist } from "./use-own-wishlist";
import { WishHeading, WishSkeleton } from "./wish-frame";

function NothingYet({ steamId }: { steamId: string }) {
	return (
		<Empty className="rounded-xl bg-tint py-10">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					<HeartIcon />
				</EmptyMedia>
				<EmptyTitle>Nothing on your wishlist yet</EmptyTitle>
				<EmptyDescription>
					Press the heart on any item, and friends can gift or trade it to you.
				</EmptyDescription>
			</EmptyHeader>
			<EmptyContent className="sm:flex-row sm:justify-center">
				<Button
					className="max-md:h-11 max-md:w-full"
					nativeButton={false}
					render={<Link href="/shop" />}
				>
					Open the shop
				</Button>
				<Button
					className="max-md:h-11 max-md:w-full"
					nativeButton={false}
					render={<Link href={profileHref(steamId, "collection") as Route} />}
					variant="secondary"
				>
					See what your book is missing
				</Button>
			</EmptyContent>
		</Empty>
	);
}

export function OwnWishlist({ steamId }: { steamId: string }) {
	const { data, error, refetch } = useOwnWishlist();
	if (!data) {
		return error ? (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Couldn't load your wishlist"
			/>
		) : (
			<WishSkeleton />
		);
	}
	const { ask, audience, items, max } = data;
	return (
		<section className="space-y-4">
			<WishHeading
				line={
					<>
						{items.length} of {max} items.
						{items.length > 1
							? " Drag to put what you want most on top."
							: null}
					</>
				}
				title="Wishlist"
			>
				<OwnWishTools audience={audience} steamId={steamId} />
			</WishHeading>
			{ask ? <AskAudience /> : null}
			{items.length > 0 ? (
				<OwnWishRows items={items} />
			) : (
				<NothingYet steamId={steamId} />
			)}
		</section>
	);
}
