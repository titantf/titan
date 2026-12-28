"use client";

// A custom taunt (#1696) as its class dances it, in 3D: the same dance file
// the servers' models are made from (public/art/taunts). A taunt for more than
// one class has a button per class. Until the dancer is in, and for good on a
// weak phone or without 3D, the item's picture stands there; Low performance
// mode keeps it too, with a button for the 3D one.
import {
	type CustomTaunt,
	TAUNTS,
	tauntClassName,
} from "@hype/contracts/taunts";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { useRef, useState } from "react";

import { keepsStill } from "@/components/inventory/keeps-still";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { BACKDROP } from "@/components/tf2/merc-poster";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import { useReached } from "@/components/worn-look/use-reached";
import { useStill3d } from "@/hooks/use-lite";
import { itemImageUrl } from "@/lib/items";

import { useStageControl } from "../inspect/stage-control";

const PICKED =
	"bg-tint aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";

function Dancer({
	className,
	image,
	taunt: { classes, name, slug },
	unusual,
}: {
	className?: string;
	image: string | null | undefined;
	taunt: CustomTaunt;
	unusual: number | undefined;
}) {
	const box = useRef<HTMLDivElement>(null);
	const reached = useReached(box);
	// In the item viewer the 3D was asked for already.
	const inspecting = useStageControl() !== null;
	const { hold, offer, show } = useStill3d(inspecting);
	const [asked, setAsked] = useState(inspecting);
	const wanted = reached && !hold && (asked || !keepsStill());
	const [cls, setCls] = useState(classes[0]);
	const [ready, setReady] = useState(false);
	return (
		<div className={cn("grid gap-2", className)}>
			<div
				className="relative isolate h-[var(--stage-h,18rem)] w-full overflow-hidden rounded-xl bg-brand"
				data-taunt={ready ? "ready" : "still"}
				ref={box}
				style={BACKDROP}
			>
				{ready ? null : (
					// biome-ignore lint/performance/noImgElement: static pictures from public/art/items
					<img
						alt=""
						className="absolute inset-0 size-full object-contain p-3"
						decoding="async"
						height={512}
						src={itemImageUrl(image)}
						width={512}
					/>
				)}
				{offer ? (
					<ShowIn3dButton
						onClick={() => {
							setAsked(true);
							show();
						}}
					/>
				) : null}
				{wanted ? (
					<MercStageView
						className={cn(
							"absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing",
							ready || "opacity-0"
						)}
						label={`${tauntClassName(cls)} dancing the ${name}, drag to turn`}
						onState={(state) => {
							// The class before dances on until the next one is in.
							if (state !== "loading") {
								setReady(state === "ready");
							}
						}}
						spec={{
							act: { clip: `/art/taunts/${slug}.json`, taunt: true },
							cls,
							unusual,
						}}
					/>
				) : null}
			</div>
			{classes.length > 1 && wanted ? (
				<ToggleGroup
					aria-label="Class"
					onValueChange={([value]) => {
						setCls(classes.find((one) => one === value) ?? cls);
					}}
					size="sm"
					value={[cls]}
				>
					{classes.map((one) => (
						<ToggleGroupItem className={PICKED} key={one} value={one}>
							{tauntClassName(one)}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			) : null}
		</div>
	);
}

export function TauntPreview({
	className,
	image,
	slug,
	unusual,
}: {
	className?: string;
	/** The item's picture path. */
	image: string | null | undefined;
	/** The item's `function`. */
	slug: string | null | undefined;
	/** The effect of an Unusual copy. */
	unusual?: number;
}) {
	const taunt = TAUNTS.find((one) => one.slug === slug?.trim());
	return taunt ? (
		<Dancer
			className={className}
			image={image}
			key={taunt.slug}
			taunt={taunt}
			unusual={unusual}
		/>
	) : null;
}
