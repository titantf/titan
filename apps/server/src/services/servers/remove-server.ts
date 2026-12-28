// Takes a game server out of the registry, and out of every list that names it:
// its map pool, its template, mission pools and uploaded plugins. A name left in
// one of those lists would keep staff from saving or deleting it later.
import {
	GameServerModel,
	MapPoolServerModel,
	MissionPoolModel,
	PluginUploadModel,
	RconCommandModel,
	ServerTemplateModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notFound } from "../../lib/errors";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { serverLabel } from "./live";
import { forgetServerTokens } from "./tokens";

export async function removeServer(
	id: string,
	actor: StaffActor
): Promise<void> {
	const serverId = await withTransaction(async (session) => {
		const doc = await GameServerModel.findByIdAndDelete(id, { session }).lean();
		if (!doc) {
			throw notFound("Server not found");
		}
		// Nobody will ever claim them (#826).
		await RconCommandModel.deleteMany(
			{ issued: false, serverId: doc._id },
			{ session }
		);
		await MapPoolServerModel.deleteMany({ serverId: doc._id }, { session });
		// No revision goes up: for the other servers nothing changes.
		const gone = { serverIds: doc._id };
		const quiet = { session, timestamps: false };
		await ServerTemplateModel.updateMany(gone, { $pull: gone }, quiet);
		await MissionPoolModel.updateMany(gone, { $pull: gone }, quiet);
		await PluginUploadModel.updateMany(gone, { $pull: gone }, quiet);
		await logStaffAction(
			actor,
			`deleted game server ${serverLabel(doc)} (${doc.address}, ${String(doc._id)})`,
			{ session }
		);
		return doc._id;
	});
	forgetServerTokens(serverId);
}
