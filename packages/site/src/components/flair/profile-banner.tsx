import {
	type FlairLoadout,
	themeHides,
	themeOfSetItem,
	themePieceId,
} from "@hype/contracts/flair-catalog";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { EarlyPicture } from "@/components/site/early-picture";
import { bannerSrc, uploadSrc } from "@/lib/art-src";
import { siteArt } from "@/lib/platform";

import { BannerArt } from "./art";
import { flairSlug, ownerAttr, wornId, wornTheme } from "./flair-model";
import { ProfileEffect } from "./profile-effect";
import { ThemeBannerMotion } from "./theme-scene";

/**
 * The banner when a player has no profile background: the bar of the Titan
 * headquarters cafeteria, titan.tf's own scene in full colour (noted in
 * apps/web/ART-CREDITS.md), never an empty box.
 */
export const DEFAULT_BANNER = "/art/banners/titan-hq.webp";
/** The same, 960 pixels wide: a third of the bytes on a slow phone (#1459). */
export const DEFAULT_BANNER_PHONE = "/art/banners/titan-hq-phone.webp";

/** Pixels across for a phone, whose banner is 320 to 640 CSS pixels wide. */
const PHONE_PX = 900;
/**
 * A phone's copy of a player's own background (#1459): of an upload, of a
 * legacy picture and of one on imgur. From every other place, and of a GIF, it
 * is the picture itself.
 */
const phoneCopy = (background: string): string =>
	uploadSrc(background) ?? siteArt(bannerSrc(background, PHONE_PX));

/** The two screens, as Tailwind's `sm:` splits them. */
const WIDER = "(min-width: 40rem)";
const PHONE = `not all and ${WIDER}`;
/** Draws `--banner-phone` or `--banner-wide`. */
const TWO_PICTURES =
	"bg-(image:--banner-phone) bg-center bg-cover sm:bg-(image:--banner-wide)";

/**
 * Asks for the picture that shows. The banner of a theme covers the
 * background, so that one comes first: by night, as the site is unless the
 * viewer chose the light look (#1459).
 */
function EarlyBanner({
	cover,
	phone,
	wide,
}: {
	/** The theme whose banner covers the background. */
	cover: string | undefined;
	phone: string;
	wide: string;
}) {
	if (cover) {
		return (
			<EarlyPicture
				src={siteArt(`/themes/${flairSlug(cover)}/banner-night.webp`)}
			/>
		);
	}
	if (phone === wide) {
		return <EarlyPicture src={wide} />;
	}
	return (
		<>
			<EarlyPicture media={WIDER} src={wide} />
			<EarlyPicture media={PHONE} src={phone} />
		</>
	);
}

/**
 * The banner strip of a profile header. Without flair it is the Titan+
 * profile background, else the headquarters scene above. An equipped
 * banner is drawn as a layer over that background (so it wins), and an
 * equipped effect plays over both. The background stays underneath, so it
 * comes back when "Show other players' flair" hides the banner; under a
 * theme's banner, a solid picture, it is only loaded then. The banner of
 * a profile theme moves while its theme is worn too, unless the player put an
 * effect on top of it. `effectOver` leaves the effect out: the player card
 * plays it over the whole card (player-card.tsx).
 */
export function ProfileBanner({
	background,
	className,
	effectOver = false,
	flair,
	preload = false,
	steamId,
}: {
	background?: string | null;
	className?: string;
	effectOver?: boolean;
	flair?: FlairLoadout | null;
	/**
	 * The banner is the page's LCP (a profile's header). A CSS background is
	 * invisible to the preload scanner: announce it so it loads with the HTML.
	 */
	preload?: boolean;
	steamId?: string | null;
}) {
	const banner = wornId(flair, "banner");
	const effect = wornId(flair, "effect");
	const theme = wornTheme(flair);
	const moving =
		theme &&
		banner === themePieceId(theme, "banner") &&
		themeHides(flair, "effect")
			? theme
			: undefined;
	const src = siteArt(background || DEFAULT_BANNER);
	const phone = background
		? phoneCopy(background)
		: siteArt(DEFAULT_BANNER_PHONE);
	const cover = banner ? themeOfSetItem(banner) : undefined;
	const picture = {
		"--banner-phone": `url(${JSON.stringify(phone)})`,
		"--banner-wide": `url(${JSON.stringify(src)})`,
	} as CSSProperties;
	return (
		<div
			className={cn(
				"relative h-40 overflow-hidden bg-muted md:h-56",
				!cover && TWO_PICTURES,
				className
			)}
			data-flair-context={banner || effect ? "profile" : undefined}
			data-flair-owner={banner || effect ? ownerAttr(steamId) : undefined}
			data-slot="profile-banner"
			style={cover ? undefined : picture}
		>
			{cover ? (
				<span
					aria-hidden="true"
					className={cn("absolute inset-0 hidden", TWO_PICTURES)}
					data-flair-under=""
					style={picture}
				/>
			) : null}
			{preload ? (
				<EarlyBanner cover={cover?.id} phone={phone} wide={src} />
			) : null}
			{banner ? <BannerArt id={banner} /> : null}
			{moving ? <ThemeBannerMotion theme={moving} /> : null}
			{effect && !effectOver ? <ProfileEffect id={effect} /> : null}
		</div>
	);
}
