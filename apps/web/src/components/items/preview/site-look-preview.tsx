"use client";

import type { FlairMine } from "@hype/contracts/flair";
import { type FlairItem, findFlairItem } from "@hype/contracts/flair-catalog";
import { siteItemOfFunction } from "@hype/contracts/site-items";
import {
	findWardrobeItem,
	type WardrobeItem,
} from "@hype/contracts/wardrobe-catalog";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";

import { tryOn } from "@/components/flair/flair-model";
import { FlairPicture, FlairPreview } from "@/components/flair/flair-preview";
import { FLAIR_QUERY_KEY } from "@/components/flair/use-my-flair";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";

import { unusualEffectOf } from "./unusual-effects";

// The 3D figure: loaded when an unusual's preview opens.
const UnusualStage = dynamic(
	() => import("./unusual-stage").then((module) => module.UnusualStage),
	{ loading: () => <div className="tf2-skin-stage" />, ssr: false }
);

/** The Flair tried on with what the viewer wears, on their own card. */
function FlairTryOn({ item }: { item: FlairItem }) {
	const { data: me } = useMe();
	const flair = useQuery({
		enabled: Boolean(me),
		queryFn: () => api.get<FlairMine>("/api/flair/mine"),
		queryKey: FLAIR_QUERY_KEY,
	});
	const profile = me?.profile;
	if (profile && flair.data) {
		return (
			<FlairPreview
				loadout={tryOn(flair.data.equipped, { id: item.id, kind: item.kind })}
				self={{
					avatar: profile.avatar,
					name: profile.name,
					nameColor: profile.nameColor,
					steamId: profile.steamId,
				}}
			/>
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

/** The Wardrobe piece moving, or its still when it has no clip. */
function WardrobeLoop({ item }: { item: WardrobeItem }) {
	return (
		<div className="aspect-[16/10] overflow-hidden rounded-lg bg-[#4a1d19]">
			{item.clip ? (
				<video
					autoPlay
					className="size-full object-cover"
					loop
					muted
					playsInline
					poster={item.image}
					src={item.clip}
				/>
			) : (
				// biome-ignore lint/performance/noImgElement: static stills from public/wardrobe
				<img
					alt=""
					className="size-full object-cover"
					height={600}
					src={item.image}
					width={450}
				/>
			)}
		</div>
	);
}

/**
 * The preview of a Site Look item (#933), by its store item's function. An
 * unusual plays its game effect on your class in 3D; `compact` (the hover
 * card) keeps the clip or still, so moving over a shop never loads 3D.
 */
export function SiteLookPreview({
	fn,
	className,
	compact = false,
}: {
	fn: string | null | undefined;
	className?: string;
	compact?: boolean;
}) {
	const ref = siteItemOfFunction(fn);
	const flair = ref?.source === "flair" ? findFlairItem(ref.id) : undefined;
	const piece =
		ref?.source === "wardrobe" ? findWardrobeItem(ref.id) : undefined;
	const effect = piece && !compact ? unusualEffectOf(piece) : undefined;
	return (
		<div className={className}>
			{flair ? <FlairTryOn item={flair} /> : null}
			{piece && effect ? <UnusualStage effect={effect} item={piece} /> : null}
			{piece && !effect ? <WardrobeLoop item={piece} /> : null}
		</div>
	);
}
