// The two MvM datasets as model bundles (the stats services are written
// against one bundle and pick the dataset per request).
import {
	MvmAuthorModel,
	MvmMapModel,
	MvmMissionCompletionModel,
	MvmMissionModel,
	MvmPlayerModel,
	MvmTourModel,
	MvmWaveModel,
} from "./classic-mvm";
import {
	NovusAuthorModel,
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusPlayerModel,
	NovusTourModel,
	NovusWaveModel,
} from "./novus-mvm";

/** Models of one MvM dataset (the services are written against this bundle). */
export const MVM_DATASETS = {
	classic: {
		author: MvmAuthorModel,
		completion: MvmMissionCompletionModel,
		map: MvmMapModel,
		mission: MvmMissionModel,
		player: MvmPlayerModel,
		tour: MvmTourModel,
		wave: MvmWaveModel,
	},
	novus: {
		author: NovusAuthorModel,
		completion: NovusMissionCompletionModel,
		map: NovusMapModel,
		mission: NovusMissionModel,
		player: NovusPlayerModel,
		tour: NovusTourModel,
		wave: NovusWaveModel,
	},
} as const;
export type MvmDataset = keyof typeof MVM_DATASETS;
export const MVM_DATASET_NAMES = ["novus", "classic"] as const;
