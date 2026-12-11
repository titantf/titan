import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { cn } from "@hype/ui/lib/utils";

import { BannerArt } from "./art";
import { ownerAttr, wornId } from "./flair-model";
import { ProfileEffect } from "./profile-effect";

/**
 * The banner when a player has no profile background: TF2's own 2Fort main
 * menu background (credited in apps/web/ART-CREDITS.md), never an empty box.
 */
export const DEFAULT_BANNER = "/art/banners/2fort-menu.webp";

/**
 * The banner strip of a profile header. Without flair it is the Titan+
 * profile background, else the TF2 menu background above. An equipped
 * banner is drawn as a layer over that background (so it wins), and an
 * equipped effect plays over both. The background stays underneath, so it
 * comes back when "Show other players' flair" hides the banner.
 */
export function ProfileBanner({
	background,
	className,
	flair,
	steamId,
}: {
	background?: string | null;
	className?: string;
	flair?: FlairLoadout | null;
	steamId?: string | null;
}) {
	const banner = wornId(flair, "banner");
	const effect = wornId(flair, "effect");
	return (
		<div
			className={cn(
				"bg-muted relative h-40 overflow-hidden bg-cover bg-center md:h-56",
				className
			)}
			data-flair-context={banner || effect ? "profile" : undefined}
			data-flair-owner={banner || effect ? ownerAttr(steamId) : undefined}
			style={{
				backgroundImage: `url(${JSON.stringify(background || DEFAULT_BANNER)})`,
			}}
		>
			{banner ? <BannerArt id={banner} /> : null}
			{effect ? <ProfileEffect id={effect} /> : null}
		</div>
	);
}
