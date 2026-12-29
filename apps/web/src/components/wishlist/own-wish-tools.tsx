"use client";

// Who sees your wishlist, and its link to pass on (#4987).
import type { WishlistAudience } from "@hype/contracts/wishlist";
import { Button } from "@hype/ui/components/button";
import { GlobeIcon, HeartIcon, LockIcon, UsersIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	CopyCheckIcon,
	useCopied,
} from "@/components/core/micro/copy-check-icon";
import { PickMenu } from "@/components/social/insights/pick-menu";
import { profileHref } from "@/config/profile-pages";
import { toast } from "@/lib/toast";

import { useSaveAudience } from "./use-own-wishlist";
import { AUDIENCE_LABELS } from "./wish-list";

const ICONS: Record<WishlistAudience, ReactNode> = {
	everyone: <GlobeIcon />,
	friends: <UsersIcon />,
	private: <LockIcon />,
};

/** What a copied link is good for, by who may open it. */
const COPIED: Record<WishlistAudience, string> = {
	everyone: "Link copied",
	friends: "Link copied. Only your friends can open it.",
	private: "Link copied, but only you can see your wishlist now.",
};

export function OwnWishTools({
	audience,
	steamId,
}: {
	audience: WishlistAudience;
	steamId: string;
}) {
	const save = useSaveAudience();
	const { copied, copy } = useCopied();
	const share = async () => {
		const url = `${window.location.origin}${profileHref(steamId, "wishlist")}`;
		if (await copy(url)) {
			toast.success(COPIED[audience]);
		} else {
			toast.error("Your browser did not copy the link.");
		}
	};
	return (
		<div className="flex shrink-0 gap-2">
			<PickMenu
				align="end"
				className="h-8 bg-secondary px-3 text-foreground text-sm hover:bg-secondary/80 max-md:h-11 max-md:flex-1"
				icon={ICONS[audience]}
				labels={AUDIENCE_LABELS}
				onChange={save}
				title="Who can see my wishlist"
				value={audience}
			/>
			<Button
				className="max-md:h-11 max-md:flex-1"
				onClick={share}
				variant="secondary"
			>
				<CopyCheckIcon copied={copied} />
				Copy link
			</Button>
		</div>
	);
}

const CHOICES: { audience: WishlistAudience; label: string }[] = [
	{ audience: "friends", label: "Friends" },
	{ audience: "everyone", label: "Everyone" },
	{ audience: "private", label: "Keep private" },
];

/** Asked once, of a player whose list came from the old favourites. */
export function AskAudience() {
	const save = useSaveAudience();
	return (
		<section className="flex flex-col gap-4 rounded-xl bg-rose-500/10 p-4 md:flex-row md:items-center md:justify-between">
			<div className="flex min-w-0 gap-3">
				<HeartIcon
					aria-hidden="true"
					className="mt-0.5 size-5 shrink-0 fill-current text-rose-500"
				/>
				<div className="min-w-0">
					<h3 className="font-semibold">
						Your favourites are now your wishlist
					</h3>
					<p className="text-muted-foreground text-sm">
						Only you can see it. Show it, and friends can gift or trade you
						these items.
					</p>
				</div>
			</div>
			<div className="flex shrink-0 gap-2">
				{CHOICES.map(({ audience, label }) => (
					<Button
						className="max-md:h-11 max-md:flex-1 max-md:px-2"
						key={audience}
						onClick={() => save(audience)}
						variant={audience === "friends" ? "default" : "secondary"}
					>
						{label}
					</Button>
				))}
			</div>
		</section>
	);
}
