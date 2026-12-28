// Test servers staff made on Alchemy (titantf/titan#667) and how far the setup
// of each one is: the `test-server-setup` job works off the open rows. They
// are not in the server registry, so no list, job or statistic counts them.
// Who made or reset one is in the staff log.
import {
	TEST_SETUP_STATES,
	type TestSetupState,
} from "@hype/contracts/staff-test-servers";
import { Schema, type Types } from "mongoose";

import { defineModel } from "../../lib/model";

const testServerSchema = new Schema(
	{
		/** Failed tries since the last request. */
		attempts: { default: 0, type: Number },
		checkedAt: { default: null, type: Date },
		message: { default: "", maxlength: 400, type: String },
		name: { maxlength: 48, required: true, type: String },
		/** The job has something to do. */
		open: { default: false, type: Boolean },
		/** A run that sees another value stops writing. */
		requestedAt: { required: true, type: Date },
		/** Alchemy's id of the server. */
		serverId: { match: /^[a-f0-9]{24}$/, required: true, type: String },
		state: { enum: TEST_SETUP_STATES, required: true, type: String },
		version: { default: "", maxlength: 40, type: String },
	},
	{ collection: "test_servers", versionKey: false }
);
testServerSchema.index({ serverId: 1 }, { unique: true });
testServerSchema.index({ open: 1, checkedAt: 1 });

export const TestServerModel = defineModel("TestServer", testServerSchema);

/** A stored row, as `lean()` reads it. */
export interface TestServerRow {
	_id: Types.ObjectId;
	attempts: number;
	checkedAt: Date | null;
	message: string;
	name: string;
	open: boolean;
	requestedAt: Date;
	serverId: string;
	state: TestSetupState;
	version: string;
}
