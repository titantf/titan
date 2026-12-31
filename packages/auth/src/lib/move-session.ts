// What a browser keeps when the same player signs in again there (#5813): the
// name they gave the device, and its notifications, which stop with the
// session that turned them on. Nothing else moves: the new session passes the
// two-step check itself.
import { DeviceSessionModel, WebPushSubscriptionModel } from "@hype/db";

import type { SessionMove } from "../plugins/steam-session";

export async function moveSession({
	from,
	to,
	userId,
}: SessionMove): Promise<void> {
	const device = await DeviceSessionModel.findOne(
		{ sessionId: from, userId },
		{ browser: 1, mobile: 1, name: 1, os: 1, steamId: 1 }
	).lean();
	if (device?.name) {
		const { browser, mobile, name, os, steamId } = device;
		await DeviceSessionModel.updateOne(
			{ sessionId: to },
			{
				$set: { name },
				$setOnInsert: { browser, mobile, os, steamId, userId },
			},
			{ upsert: true }
		);
	}
	await WebPushSubscriptionModel.updateMany(
		{ sessionId: from, userId },
		{ $set: { sessionId: to } }
	);
}
