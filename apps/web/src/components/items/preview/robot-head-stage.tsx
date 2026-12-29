"use client";

// A robot head (#1718) as the game's own model, the one that lies on the
// ground in Mann vs. Machine, in the lit room of the Wardrobe. Its picture, a
// render of the same model, stands there while it loads and without WebGL.
import {
	ROBOT_HEAD_MODEL_DIR,
	robotHeadLookOf,
} from "@hype/contracts/robot-heads";
import { cn } from "@hype/ui/lib/utils";

import { WornStageScene } from "@/components/worn-look/worn-look-stage";
import { itemImageUrl } from "@/lib/items";

export function RobotHeadStage({
	className,
	image,
	name,
}: {
	className?: string;
	/** The item's picture path: it names the model. */
	image: string | null | undefined;
	name: string;
}) {
	const look = robotHeadLookOf(image);
	if (!look) {
		return null;
	}
	return (
		<figure aria-label={name} className={cn("tf2-skin-stage", className)}>
			<WornStageScene
				fallback={
					// biome-ignore lint/performance/noImgElement: static pictures from public/art/items
					<img alt="" height={512} src={itemImageUrl(image)} width={512} />
				}
				fill
				label={`${name}, drag to turn`}
				models={{
					alone: true,
					bodygroups: {},
					items: [],
					player: `${ROBOT_HEAD_MODEL_DIR}${look.model}`,
					pose: look.pose,
					skin: look.skin,
					team: "blu",
				}}
				turn="spin"
			/>
		</figure>
	);
}
