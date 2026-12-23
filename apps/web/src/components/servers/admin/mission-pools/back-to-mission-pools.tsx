import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";

import { MISSION_POOLS_HREF } from "./mission-queries";

/** "All pools", the way back to the list. */
export function BackToMissionPools() {
	return (
		<Button
			nativeButton={false}
			render={<Link href={MISSION_POOLS_HREF} />}
			variant="outline"
		>
			<ArrowLeftIcon data-icon="inline-start" />
			All pools
		</Button>
	);
}
