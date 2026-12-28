"use client";

// A Backbling (#2021) on the back of a class, in 3D: the item's own TF2 model
// where titan-effects puts it in game, in its paint, with a button per class.
// Until the class is in, and for good on a weak phone or without 3D, the item's
// picture stands there; Low performance mode keeps it too, with a button for
// the 3D one.
import { BACKBLING_ITEM_TYPE } from "@hype/contracts/backblings";
import type { TfClass } from "@hype/tf-stage";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { cn } from "@hype/ui/lib/utils";
import { useRef, useState } from "react";

import { keepsStill } from "@/components/inventory/keeps-still";
import { ShowIn3dButton } from "@/components/site/show-in-3d";
import { CLASSES, classTitle } from "@/components/tf2/classes";
import { BACKDROP } from "@/components/tf2/merc-poster";
import { MercStageView } from "@/components/tf2/merc-stage-late";
import { useReached } from "@/components/worn-look/use-reached";
import { useStill3d } from "@/hooks/use-lite";
import { backblingWorn } from "@/lib/backbling-worn";

import { useStageControl } from "../inspect/stage-control";
import { ItemImg } from "../item-image";

const PICKED =
	"bg-tint aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand";

/** From behind, and a little from his side. */
const FROM_BEHIND = Math.PI - 0.5;

export function BackblingStage({
	className,
	image,
	name,
	paint,
	slug,
	unusual,
}: {
	className?: string;
	/** The item's picture path. */
	image: string | null | undefined;
	name: string;
	/** The paint of a painted copy (#309). */
	paint: string | null | undefined;
	/** The item's `function`. */
	slug: string | null | undefined;
	/** The effect of an Unusual copy. */
	unusual: number | undefined;
}) {
	const box = useRef<HTMLDivElement>(null);
	const reached = useReached(box);
	// In the item viewer the 3D was asked for already.
	const inspecting = useStageControl() !== null;
	const { hold, offer, show } = useStill3d(inspecting);
	const [asked, setAsked] = useState(inspecting);
	const wanted = reached && !hold && (asked || !keepsStill());
	const [cls, setCls] = useState<TfClass>("scout");
	const [ready, setReady] = useState(false);
	const back = backblingWorn(slug, cls, paint);
	return (
		<div className={cn("grid gap-2", className)}>
			<div
				className="relative isolate h-[var(--stage-h,18rem)] w-full overflow-hidden rounded-xl bg-brand"
				data-backbling={ready ? "ready" : "still"}
				ref={box}
				style={BACKDROP}
			>
				{ready ? null : (
					<span className="absolute inset-0 block p-3">
						<ItemImg
							alt=""
							effect={{ fn: paint, type: BACKBLING_ITEM_TYPE }}
							image={image}
							preview={false}
							size={264}
						/>
					</span>
				)}
				{offer ? (
					<ShowIn3dButton
						onClick={() => {
							setAsked(true);
							show();
						}}
					/>
				) : null}
				{wanted && back ? (
					<MercStageView
						className={cn(
							"absolute inset-0 size-full cursor-grab touch-pan-y active:cursor-grabbing",
							ready || "opacity-0"
						)}
						label={`${name} on the back of the ${classTitle(cls)}`}
						onState={(state) => {
							// The class before stays until the next one is in.
							if (state !== "loading") {
								setReady(state === "ready");
							}
						}}
						spec={{ back, cls, unusual, yaw: FROM_BEHIND }}
					/>
				) : null}
			</div>
			{wanted ? (
				<ToggleGroup
					aria-label="Class"
					className="flex-wrap"
					onValueChange={([value]) => {
						setCls(CLASSES.find(({ id }) => id === value)?.id ?? cls);
					}}
					size="sm"
					value={[cls]}
				>
					{CLASSES.map(({ id, name: title }) => (
						<ToggleGroupItem className={PICKED} key={id} value={id}>
							{title}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
			) : null}
		</div>
	);
}
