// StatisticsSnapshot: new. The pre-computed /stats dashboard (legacy
// regenerated api/statistics.html nightly via cron).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { Mixed } = Schema.Types;

const statisticsSnapshotSchema = new Schema(
	{
		data: { required: true, type: Mixed },
		durationMs: { default: 0, type: Number },
		generatedAt: { required: true, type: Date },
		key: { required: true, type: String, unique: true }, // e.g. "statistics"
	},
	{ collection: "statistics_snapshots", timestamps: true }
);
export const StatisticsSnapshotModel = defineModel(
	"StatisticsSnapshot",
	statisticsSnapshotSchema
);
export type StatisticsSnapshot = InferSchemaType<
	typeof statisticsSnapshotSchema
>;
