import "./farm-land.css";
import "./farm-teaser.css";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { NewBadge } from "@/components/site/new-badge";
import { TodoMark } from "@/components/site/section-count";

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
				<NewBadge className="tf-teaser-new" href="/arcade/farm" look="plain" />
				<h2 className="font-display font-extrabold text-3xl uppercase leading-[0.95]">
					Titan Farm
					<TodoMark
						className="ml-2 align-middle"
						kinds={["farm-check-in", "farm-harvest", "farm-water"]}
					/>
				</h2>
				<p className="tf-teaser-text text-sm">
					Grow up to five crops at once, water them with the drips that fill
					your tank every 30 seconds, and harvest them for credits and XP.
					Friends can water your crops once a day.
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
