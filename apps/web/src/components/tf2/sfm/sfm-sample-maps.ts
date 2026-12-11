// The maps the Set step's skeleton is measured from while the stage reads
// the real list. Never shown: Skullet lays the step out unseen from them and
// draws a bar per name and a block per spot. As many maps and spots as the
// site's TF2 maps have today, so the skeleton is as tall as the list.

import type { MapInfo } from "@hype/tf-stage";

const SPOTS_PER_MAP = [5, 3, 2, 4, 4, 4, 2, 5, 4, 6];

function sampleMap(index: number, spots: number): MapInfo {
	return {
		ambient: "#808080",
		bytes: 0,
		file: "sample.glb",
		id: `sample-${index}`,
		name: "Map name",
		sky: null,
		spots: Array.from({ length: spots }, (_, n) => ({
			facing: 0,
			id: `spot-${n}`,
			name: "Spot name",
			position: [0, 0, 0],
		})),
		sun: { color: "#ffffff", direction: [0, -1, 0] },
	};
}

export const SAMPLE_MAPS: readonly MapInfo[] = SPOTS_PER_MAP.map(
	(spots, index) => sampleMap(index, spots)
);
