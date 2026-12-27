"use client";

// The scene of a member's own design behind the whole website (#1947), and its
// fonts. Where it lies is in src/site-own.css.
import type { ThemeLook } from "@hype/contracts/theme-look";

import { FontSheet } from "@/components/flair/font-sheet";
import { DesignScene } from "@/components/flair/theme-scene";
import { ownSiteFonts } from "@/lib/site-own";
import "@/site-own.css";

export function OwnSiteScene({ look }: { look: ThemeLook }) {
	return (
		<div className="own-site-scene">
			{ownSiteFonts(look).map((href) => (
				<FontSheet href={href} key={href} />
			))}
			<DesignScene look={look} />
		</div>
	);
}
