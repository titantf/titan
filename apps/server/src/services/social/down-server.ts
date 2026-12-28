// "Playing on" follows the server list (#3559). A game session outlives its
// server by up to 10 minutes, so that a short outage does not end it, but
// nobody is shown on a server that is offline.
import { isDownAt } from "../servers/live-state/read";

/** The profile without the server it is on while that server is offline. */
export async function withoutDownServer<
	P extends { serverIp?: string; status?: string },
>(profile: P): Promise<P> {
	const down = profile.serverIp && (await isDownAt(profile.serverIp));
	return down ? { ...profile, serverIp: "", status: "" } : profile;
}
