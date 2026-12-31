import type { SessionRole } from "../env";
import { me, openSession } from "../flows/helpers";
import type { Screen } from "./kit";

/** Another player, in a browser of their own. */
export async function otherPlayer({ context }: Screen, role: SessionRole) {
	const browser = context.browser();
	if (!browser) {
		throw new Error("no browser");
	}
	const { api } = await openSession(browser, role);
	return { api, ...(await me(api)) };
}
