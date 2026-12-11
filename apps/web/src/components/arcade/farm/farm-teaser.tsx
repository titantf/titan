import "./farm-land.css";
import "./farm-teaser.css";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { NewBadge } from "@/components/site/new-badge";

import { CropArt } from "./farm-art-crops";
import { PlotArt } from "./farm-art-land";
import { FarmArtDefs } from "./farm-art-parts";
import { FarmLand } from "./farm-art-tf2";

/**
 * Arcade hub: the card for Titan Farm. The farm (moonlit in the dark theme)
 * with a ripe Payload Pumpkin in its TF2 crate bed, and what the game is in two
 * lines.
 */
export function FarmTeaser() {
	return (
		<Link className="tf-teaser group" href="/arcade/farm">
			<div className="tf-teaser-words">
				<NewBadge className="tf-teaser-new" id="titan-farm" look="plain" />
				<h2 className="font-display text-3xl leading-[0.95] font-extrabold uppercase">
					Titan Farm
				</h2>
				<p className="tf-teaser-text text-sm">
					Plant a seed, water it with the drips that fill your tank every few
					minutes, and harvest it for credits and XP. Friends can water your
					crop once a day.
				</p>
				<span className="tf-teaser-go text-sm">
					Open the farm
					<ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
				</span>
			</div>
			<div aria-hidden="true" className="tf-teaser-art">
				<FarmArtDefs />
				<FarmLand />
				<div className="tf-teaser-bed">
					<PlotArt planted />
					<CropArt className="tf-teaser-crop" id="pumpkin" stage={3} />
				</div>
			</div>
		</Link>
	);
}
