"use client";

import type { ItemDef } from "@hype/contracts/inventory";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { SHOP_EGG_IMAGE } from "@hype/contracts/pets/eggs";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import type { CSSProperties } from "react";

import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { itemImageUrl, qualityColor } from "@/lib/items";

import { type HatchPhase, hatchMoment } from "./hatch-moment";
import { PetPortrait } from "./pet-portrait";
import "./hatch.css";

/** TF2's colour of Unusual items, the light of an Unusual pet. */
const UNUSUAL_PURPLE = "#8650AC";

/** One crack per knock, over the egg's middle, in the picture's percent. */
const CRACKS = [
	"M50 36 L46 41 L51 45 L47 50",
	"M50 36 L56 40 L61 35 L67 40 L75 36",
	"M50 36 L43 32 L38 38 L31 34 L25 39",
];

function EggHalf({ half, src }: { half: "bottom" | "top"; src: string }) {
	return (
		// biome-ignore lint/performance/noImgElement: a static picture, cut in two by CSS
		<img
			alt=""
			className="hatch-half"
			data-half={half}
			height={256}
			src={src}
			width={256}
		/>
	);
}

/**
 * An egg wobbles, cracks and bursts, and the pet comes out in its own colour
 * and size (#1997). The light is the pet's rarity, and a rarer pet gets more
 * of it. An Unusual pet (#1949) gets the most. Only a picture: the window around it says everything in words.
 */
export function HatchStage({
	eggImage,
	item,
	pet,
	phase,
	unusual,
}: {
	/** The picture of the egg it came out of; the shop's egg without one. */
	eggImage: string | undefined;
	item: ItemDef;
	pet: PetCopyView;
	phase: HatchPhase;
	unusual: UnusualEffectView | null;
}) {
	const { confetti, rays, step } = hatchMoment(pet.rarity, unusual !== null);
	const egg = itemImageUrl(eggImage || SHOP_EGG_IMAGE);
	const look = {
		"--moment": step,
		"--rar": unusual ? UNUSUAL_PURPLE : qualityColor(pet.rarity),
	} as CSSProperties;
	return (
		<div aria-hidden className="hatch" data-phase={phase} style={look}>
			<span className="hatch-glow" />
			{rays ? <span className="hatch-rays" /> : null}
			<div className="hatch-pet">
				<PetPortrait item={item} pet={{ ...pet, unusual }} />
			</div>
			<div className="hatch-egg">
				<EggHalf half="bottom" src={egg} />
				<EggHalf half="top" src={egg} />
				<svg aria-hidden className="hatch-cracks" viewBox="0 0 100 100">
					{CRACKS.map((path) => (
						<path d={path} key={path} pathLength={1} />
					))}
				</svg>
			</div>
			<span className="hatch-flash" />
			{phase === "pet" && confetti > 0 ? (
				<ConfettiBurst count={confetti} spread={110 + step * 14} />
			) : null}
		</div>
	);
}
