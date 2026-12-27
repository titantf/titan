import { prettyMap } from "@/components/servers/rotation-model";
import { BackLink } from "@/components/site/back-link";
import { PageHeader } from "@/components/site/page-header";

import { MISSIONS_PATH } from "./mission-path";

/** The top of one map's missions, the same while they load. */
export function MissionMapHeader({
	empty = false,
	map,
}: {
	/** The map has no missions to pick from. */
	empty?: boolean;
	map: string;
}) {
	return (
		<>
			<BackLink href={MISSIONS_PATH}>All maps</BackLink>
			<PageHeader
				description={
					empty
						? undefined
						: "Pick a mission for its fastest teams and the best time of each wave."
				}
				title={prettyMap(map)}
			/>
		</>
	);
}
