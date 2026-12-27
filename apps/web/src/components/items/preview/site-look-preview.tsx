"use client";

import type { FlairMine } from "@hype/contracts/flair";
import { type FlairItem, findFlairItem } from "@hype/contracts/flair-catalog";
import { isPoseKind } from "@hype/contracts/poses";
import { siteItemOfFunction } from "@hype/contracts/site-items";
import { siteThemeOfItem } from "@hype/contracts/site-themes";
import { findWardrobeItem } from "@hype/contracts/wardrobe-catalog";
import { tf2Wardrobe } from "@hype/contracts/wardrobe-tf2";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";

import { tryOn } from "@/components/flair/flair-model";
import { FlairPicture, FlairPreview } from "@/components/flair/flair-preview";
import { ThemeThumb } from "@/components/flair/theme-scene";
import { FLAIR_QUERY_KEY } from "@/components/flair/use-my-flair";
import { SiteThemeMockup } from "@/components/site-themes/site-theme-mockup";
import { SiteThemeThumb } from "@/components/site-themes/site-theme-thumb";
import { WardrobeFigure } from "@/components/wardrobe/wardrobe-figure";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { PoseTryOn } from "./pose-try-on";
import { UnusualTryOn } from "./unusual-try-on";
import "@/tf2-scene.css";

// The 3D figure: loaded when an unusual's preview opens.
const UnusualStage = dynamic(
	() => import("./unusual-stage").then((module) => module.UnusualStage),
	{ loading: () => <div className="tf2-skin-stage" />, ssr: false }
);

/**
 * The Flair tried on with what the viewer wears, on their own profile and
 * player card; `compact` leaves the player card out.
 */
function FlairTryOn({ compact, item }: { compact: boolean; item: FlairItem }) {
	const { data: me } = useMe();
	const flair = useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<FlairMine>("/api/flair/mine"),
		queryKey: FLAIR_QUERY_KEY,
	});
	const profile = me?.profile;
	if (profile) {
		// Your other looks join when they are read: the card is as tall without.
		return (
			<FlairPreview
				card={!compact}
				loadout={tryOn(flair.data?.equipped ?? {}, {
					id: item.id,
					kind: item.kind,
				})}
				self={{
					avatar: profile.avatar,
					name: profile.name,
					nameColor: profile.nameColor,
					steamId: profile.steamId,
				}}
			/>
		);
	}
	if (item.kind === "theme") {
		return (
			<ThemeThumb className="aspect-[8/5] w-full rounded-lg" id={item.id} />
		);
	}
	return (
		<div className="grid place-items-center rounded-lg bg-muted/50 p-8">
			<span className="w-32">
				<FlairPicture
					item={item}
					kind={item.kind}
					owner={me?.user.steamId ?? ""}
				/>
			</span>
		</div>
	);
}

/** The Wardrobe item of a store item: one of the site's own, or one of TF2's
 * effects and poses, whose name and picture the store item has. */
function wardrobePiece(id: string, stored: { image?: string; name?: string }) {
	const own = findWardrobeItem(id);
	const look = own ? null : tf2Wardrobe(id);
	return look
		? { id, image: "", kind: look.kind, name: "This look", ...stored }
		: own;
}

/** A pose or an effect: on the figure, and on the player's own things. */
function WardrobePreview({
	compact,
	piece,
}: {
	compact: boolean;
	piece: NonNullable<ReturnType<typeof wardrobePiece>>;
}) {
	const unusual = piece.kind === "unusual";
	const live = !compact;
	return (
		<>
			{live ? (
				<UnusualStage item={piece} />
			) : (
				<div className="aspect-[4/3]">
					<WardrobeFigure item={piece} />
				</div>
			)}
			{live && unusual ? <UnusualTryOn id={piece.id} /> : null}
			{!compact && isPoseKind(piece.kind) ? (
				<PoseTryOn id={piece.id} kind={piece.kind} />
			) : null}
		</>
	);
}

/**
 * The preview of a Site Look item (#933), by its store item's function. An
 * unusual plays over the head of your class in 3D, and so does every pose;
 * `compact` (the hover card) keeps the clip, still or drawing, so moving over
 * a shop never loads 3D or a page of the website.
 */
export function SiteLookPreview({
	fn,
	className,
	compact = false,
	image,
	name,
}: {
	fn: string | null | undefined;
	className?: string;
	compact?: boolean;
	/** The store item's own picture and name. */
	image?: string | null;
	name?: string;
}) {
	const ref = siteItemOfFunction(fn);
	const flair = ref?.source === "flair" ? findFlairItem(ref.id) : undefined;
	const piece =
		ref?.source === "wardrobe"
			? wardrobePiece(ref.id, {
					...(image ? { image } : {}),
					...(name ? { name } : {}),
				})
			: undefined;
	// It is on no profile: a page of the website shows it.
	const siteTheme = siteThemeOfItem(flair?.id);
	return (
		<div className={className}>
			{siteTheme && !compact ? <SiteThemeMockup theme={siteTheme} /> : null}
			{siteTheme && compact ? (
				<SiteThemeThumb
					className="aspect-[8/5] w-full rounded-lg"
					theme={siteTheme}
				/>
			) : null}
			{flair && !siteTheme ? (
				<FlairTryOn compact={compact} item={flair} />
			) : null}
			{piece ? <WardrobePreview compact={compact} piece={piece} /> : null}
		</div>
	);
}
