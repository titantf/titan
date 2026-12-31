"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { CheckIcon, PaletteIcon, SparklesIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";

import { CardArt } from "@/components/site/card-art";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";

import { perkControl } from "./perk-control";
import type { Perk } from "./plus-perks";
import { siteShopHref } from "./shop-filters";
import { findSiteShopItem, type SitePerkItem } from "./site-shop";

/* The perk's settings and their preview: only for a player with Titan+. */
const PlusPerkForm = dynamic(
	() =>
		import("@/components/loadout/plus-perk-form").then((m) => m.PlusPerkForm),
	{ loading: () => <Skeleton className="h-48 w-full" />, ssr: false }
);

const WIDE = "h-11 w-full rounded-full font-bold";

/** What Titan+ costs, as the Loadout's Titan+ card says (plus-settings.tsx). */
const PLUS_PRICE = "from US$2.29 / month";

/** How a player with Titan+ sets the perk. */
function howToSet({ command, title }: Perk): string {
	const control = perkControl(title);
	if (control === null) {
		return "It shows by itself with Titan+. There is nothing to set.";
	}
	if (control.card === "page") {
		return "Anyone can try the designer. With Titan+ you save and wear your designs.";
	}
	return command
		? `With Titan+ you set it here, or in game with ${command}.`
		: "With Titan+ you set it here.";
}

/** The perk's art, how it is set, and the page where it is made. */
function PerkPreview({ perk }: { perk: Perk }) {
	const control = perkControl(perk.title);
	return (
		<div className="grid place-items-center gap-3 rounded-lg bg-muted/50 p-6 text-center">
			<CardArt className="size-28 sm:size-28" src={perk.art} />
			<p className="text-muted-foreground text-sm">{howToSet(perk)}</p>
			{control?.card === "page" ? (
				<Button
					className="h-11"
					nativeButton={false}
					render={<Link href={control.href} />}
					variant="outline"
				>
					<PaletteIcon aria-hidden="true" />
					Open the designer
				</Button>
			) : null}
		</div>
	);
}

/** With Titan+: the perk is theirs, and is set right here or on its page. */
function OwnPerk({ perk }: { perk: Perk }) {
	const found = perkControl(perk.title);
	const control = found?.card === "page" ? null : found;
	return (
		<>
			{control ? null : <PerkPreview perk={perk} />}
			<p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
				<CheckIcon aria-hidden="true" className="size-4" />
				Yours with Titan+
				{control && perk.command ? (
					<span className="font-normal text-muted-foreground text-sm">
						· in game: {perk.command}
					</span>
				) : null}
			</p>
			{control ? <PlusPerkForm control={control} /> : null}
		</>
	);
}

/** Sign in, or Get Titan+. */
function PerkAction({ item }: { item: SitePerkItem }) {
	const { data: me } = useMe();
	if (!me) {
		return (
			<SteamSignInButton
				callbackURL={siteShopHref(item.ref)}
				className={WIDE}
				label="Sign in to buy"
				size="lg"
			/>
		);
	}
	return (
		<Button
			className={WIDE}
			nativeButton={false}
			render={<Link href="/plus" />}
			variant="plus"
		>
			<SparklesIcon aria-hidden="true" />
			Get Titan+
		</Button>
	);
}

/**
 * A Titan+ perk in the shop (`/shop?category=Site+Look&look=plus:<id>`): what
 * it does and that it comes with Titan+; a player with Titan+ sets it here.
 * The looks sold for credits open the normal item dialog (item-dialog.tsx).
 */
export function SiteShopDialog({
	itemRef,
	onClose,
}: {
	itemRef: string | null;
	onClose: () => void;
}) {
	const { data: me } = useMe();
	const found = findSiteShopItem(itemRef);
	const item = found?.source === "plus" ? found : undefined;
	return (
		<Dialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={Boolean(item)}
		>
			<DialogContent className="sm:max-w-lg">
				{item ? (
					<>
						<DialogHeader className="text-left">
							<p className="text-muted-foreground text-xs">{item.kindLabel}</p>
							<DialogTitle className="text-xl">{item.name}</DialogTitle>
							<DialogDescription>{item.perk.description}</DialogDescription>
						</DialogHeader>
						{me?.plus ? (
							<OwnPerk perk={item.perk} />
						) : (
							<>
								<PerkPreview perk={item.perk} />
								<p className="flex items-center gap-1.5 font-semibold text-lg">
									<SparklesIcon aria-hidden="true" className="size-4" />
									Comes with Titan+
									<span className="font-normal text-muted-foreground text-sm">
										· {PLUS_PRICE}
									</span>
								</p>
								{/* Pinned to the bottom of the phone drawer (drawer-phone.css). */}
								<DialogFooter>
									<PerkAction item={item} />
								</DialogFooter>
							</>
						)}
					</>
				) : null}
			</DialogContent>
		</Dialog>
	);
}
