import { GameServerModel } from "@hype/db";

import { absoluteSiteUrl } from "../../lib/site";
import type { ServerNode } from "./live";
import { LISTED_SERVERS } from "./servers-live";

/**
 * Where a join link outside the site leads: the Play page, which opens Steam
 * for the server (`apps/web/src/components/servers/linked-server.ts`). A bare
 * steam:// redirect leaves a phone with an error page and a computer without
 * Steam with an empty tab. A server that is not listed keeps its id in the
 * link: the page finds none and says so.
 */
export async function joinPageUrl(id: string): Promise<string> {
	const server = await GameServerModel.findOne({ _id: id, ...LISTED_SERVERS })
		.select("address")
		.lean<Pick<ServerNode, "address"> | null>();
	return absoluteSiteUrl(
		`/servers?connect=${encodeURIComponent(server?.address ?? id)}`
	);
}
