"use client";

// A mini hat (#1998) in 3D where it is worn: on a pet or on a building, at the
// size it has there in the game. An Unusual copy has its effect around it. The
// item's picture stands there while the models load and without WebGL.
import { type MiniHat, miniHatOf } from "@hype/contracts/mini-hats";
import { DEFAULT_ASSET_BASE, itemModelUrl } from "@hype/tf-stage";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";

import { LOST_FX_BASE } from "@/components/commerce/plus-lost";
import type { HatStand } from "@/components/worn-look/hat-place";
import { WornStageScene } from "@/components/worn-look/worn-look-stage";
import { itemImageUrl } from "@/lib/items";
import "@/tf2-scene.css";

/** What the hat can stand on, measured on the game's own models. */
const STANDS: readonly {
	id: string;
	label: string;
	model: string;
	/** For a screen reader. */
	on: string;
	stand: HatStand;
}[] = [
	{
		id: "pet",
		label: "On a pet",
		model: "player/items/all_class/pet_balloonicorn",
		on: "on a Balloonicorn",
		// Behind the horn, as wide as the head.
		stand: { spot: [0, 24.5, -41.5], width: 11 },
	},
	{
		id: "building",
		label: "On a building",
		model: "buildables/sentry1",
		on: "on a Sentry Gun",
		// The top of the level 1 gun.
		stand: { spot: [0, 42.1, -10], width: 11 },
	},
];

const PICKED =
	"bg-tint aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";

function Stage({
	className,
	hat,
	image,
	name,
	unusual,
}: {
	className?: string;
	hat: MiniHat;
	image: string | null | undefined;
	name: string;
	unusual: number | undefined;
}) {
	const [picked, setPicked] = useState("pet");
	const under = STANDS.find(({ id }) => id === picked) ?? STANDS[0];
	return under ? (
		<div className={cn("grid gap-2", className)}>
			<figure aria-label={name} className="tf2-skin-stage">
				<WornStageScene
					fallback={
						// biome-ignore lint/performance/noImgElement: static pictures from public/art
						<img alt="" height={512} src={itemImageUrl(image)} width={512} />
					}
					fill
					label={`${name} ${under.on}, drag to turn`}
					models={{
						bodygroups: {},
						effect: unusual ? { base: LOST_FX_BASE, id: unusual } : undefined,
						hat: {
							fit: hat.fit,
							stand: under.stand,
							url: itemModelUrl(DEFAULT_ASSET_BASE, hat.model),
						},
						items: [],
						player: itemModelUrl(DEFAULT_ASSET_BASE, under.model),
						team: "blu",
					}}
					turn="spin"
				/>
			</figure>
			<ToggleGroup
				aria-label="Where the hat is"
				onValueChange={([value]) => setPicked(value ?? picked)}
				size="sm"
				value={[picked]}
			>
				{STANDS.map(({ id, label }) => (
					<ToggleGroupItem className={PICKED} key={id} value={id}>
						{label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
		</div>
	) : null;
}

export function MiniHatStage({
	slug,
	...stage
}: {
	className?: string;
	/** The item's picture path. */
	image: string | null | undefined;
	name: string;
	/** The item's `function`. */
	slug: string | null | undefined;
	/** The effect of an Unusual copy. */
	unusual: number | undefined;
}) {
	const hat = miniHatOf(slug);
	return hat ? <Stage {...stage} hat={hat} /> : null;
}
