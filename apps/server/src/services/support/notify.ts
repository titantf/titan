import type { NotificationCategory } from "@hype/db";
import { NotificationModel } from "@hype/db";
import type { ClientSession, ObjectIdType } from "./mongo";

export interface SupportNotification {
	category?: NotificationCategory;
	href?: string;
	message: string;
	/** Legacy `parameters` (ticket / invoice / article number). */
	ref?: number;
	title: string;
	type: string;
}

/** Insert a notification for `recipientId` (legacy sender "Titan.TF Support" / "Titan.TF System"). */
export async function notifyUser(
	recipientId: ObjectIdType | string,
	n: SupportNotification,
	session?: ClientSession
): Promise<void> {
	await NotificationModel.create(
		[
			{
				category: n.category ?? "support",
				message: n.message,
				payload: { href: n.href, ref: n.ref },
				recipientId,
				title: n.title,
				type: n.type,
			},
		],
		{ session }
	);
}
