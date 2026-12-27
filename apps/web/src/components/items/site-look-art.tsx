"use client";

import {
	type FlairItem,
	type FlairKind,
	findFlairItem,
	themeOfSetItem,
} from "@hype/contracts/flair-catalog";
import { lookPicture } from "@hype/contracts/flair-drawing";
import { flairSlug } from "@hype/contracts/flair-worn";
import { siteThemeOfItem } from "@hype/contracts/site-themes";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { FlairPicture } from "@/components/flair/flair-preview";
import { ThemeThumb } from "@/components/flair/theme-scene";
import { EarlyPicture } from "@/components/site/early-picture";
import { SiteThemeThumb } from "@/components/site-themes/site-theme-thumb";
import { useMe } from "@/hooks/use-me";

/**
 * The Flair swatch is drawn for a tile of 80 px; these steps grow or shrink
 * it with the box it sits in, from a 24 px list icon to the item page.
 */
const FIT = cn(
	"@min-[2.5rem]:scale-[0.62] @min-[2rem]:scale-50 scale-[0.4]",
	"@min-[3rem]:scale-75 @min-[4rem]:scale-100 @min-[5rem]:scale-125",
	"@min-[7rem]:scale-[1.75] @min-[9rem]:scale-[2.25]",
	"@min-[11rem]:scale-[2.75] @min-[14rem]:scale-[3.5]"
);

/**
 * Far from the screen the look is not drawn, so its pictures are not loaded
 * either: a profile theme alone has eight. The box has its size without them.
 */
const BOX =
	"@container relative block size-full overflow-hidden [content-visibility:auto]";

/** The file of a theme's look, by night, as the site is dark by default. */
const THEME_FILE: Partial<Record<FlairKind, string>> = {
	backdrop: "backdrop-night",
	banner: "banner-night",
	frame: "frame",
	nameplate: "plate-night",
	theme: "thumb-night",
};

/** The picture only a style names for this look, if it has one. */
function stylePicture({ drawing, id, kind }: FlairItem): string | null {
	if (drawing) {
		return lookPicture(id);
	}
	const siteTheme = siteThemeOfItem(id);
	if (siteTheme) {
		return `/site-themes/${siteTheme}.svg`;
	}
	const theme = themeOfSetItem(id);
	const file = THEME_FILE[kind];
	return theme && file ? `/themes/${flairSlug(theme.id)}/${file}.webp` : null;
}

/** The picture of a Flair item: the look itself, drawn, as it is worn. */
export function SiteLookArt({
	id,
	name,
	priority = false,
}: {
	id: string;
	name: string;
	/**
	 * Above the fold: a style names the picture, so the browser would find it
	 * late and load it after every script (#3100). Ask for it with the HTML.
	 */
	priority?: boolean;
}) {
	const { data: me } = useMe();
	const item = findFlairItem(id);
	if (!item) {
		return null;
	}
	// A theme's own picture fills the box; a look is drawn as it is worn.
	const siteTheme = siteThemeOfItem(id);
	let art: ReactNode;
	if (siteTheme) {
		art = <SiteThemeThumb className="size-full" theme={siteTheme} />;
	} else if (item.kind === "theme") {
		art = <ThemeThumb className="size-full" id={id} />;
	} else {
		art = (
			<span
				aria-hidden="true"
				className={cn(
					"absolute top-1/2 left-1/2 w-16 -translate-x-1/2 -translate-y-1/2",
					FIT
				)}
			>
				<FlairPicture
					item={item}
					kind={item.kind}
					owner={me?.user.steamId ?? ""}
				/>
			</span>
		);
	}
	const early = priority ? stylePicture(item) : null;
	return (
		<>
			{early ? <EarlyPicture src={early} /> : null}
			{name ? (
				<span aria-label={name} className={BOX} role="img">
					{art}
				</span>
			) : (
				<span className={BOX}>{art}</span>
			)}
		</>
	);
}
