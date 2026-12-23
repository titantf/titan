import { createHmac } from "node:crypto";
import { rateLimitSubjectIp } from "@hype/contracts/client-ip";

import { ENV } from "../env.server";

/**
 * Keyed hash of a client address (IPv6: its /64): tells whether two requests
 * came from the same network without storing the address.
 */
export const networkKey = (ip: string): string =>
	createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(`network:${rateLimitSubjectIp(ip)}`)
		.digest("base64url")
		.slice(0, 22);
