// The log of what sponsors do on their server (titantf/titan#672). One row per
// change in the staff log, so staff see it at /admin/logs; the same rows are
// the "Recent changes" of the panel.
import type { SponsoredChange } from "@hype/contracts/sponsored-server-panel";
import { type mongoose, ServerLogModel } from "@hype/db";

import { logStaffAction, type StaffActor } from "../../admin/logs";
import { staffPlace } from "../format";
import type { SponsoredAccess } from "./access";

const SHOWN = 20;
const targetOf = (serverId: string) => `sponsored:${serverId}`;
/** Ends the part that names the server, before what was done. */
const DONE_RE = /, as (?:owner|co-admin|root): /;
/** A machine's own words about a late failure: for staff only. */
const FAILED_RE = / \(failed: [\s\S]*\)$/;

export type SponsorLog = (
	text: string,
	session?: mongoose.ClientSession
) => Promise<unknown>;

/** Writes the log row of a change by this person on this server. */
export const sponsorLog =
	(actor: StaffActor, { role, server }: SponsoredAccess): SponsorLog =>
	(text, session) =>
		logStaffAction(
			actor,
			`sponsored server ${staffPlace(server).name}, as ${role}: ${text}`,
			{ on: { target: targetOf(String(server._id)) }, session }
		);

/** What was changed on the panel since this owner's time began. */
export async function sponsorChanges({
	server,
	startedAt,
}: SponsoredAccess): Promise<SponsoredChange[]> {
	const rows = await ServerLogModel.find({
		createdAt: { $gte: startedAt },
		target: targetOf(String(server._id)),
	})
		.select({ createdAt: 1, message: 1, name: 1, steamId: 1 })
		.sort({ createdAt: -1 })
		.limit(SHOWN)
		.lean();
	return rows.flatMap((row) => {
		// Without the actor in front: a player's name may hold any words.
		const message = row.message.slice(
			`"${row.name} <${row.steamId}><>" `.length
		);
		const done = DONE_RE.exec(message);
		return done && row.createdAt
			? [
					{
						at: row.createdAt.toISOString(),
						by: row.name ?? "",
						id: String(row._id),
						text: message
							.slice(done.index + done[0].length)
							.replace(FAILED_RE, " (failed)"),
					},
				]
			: [];
	});
}
