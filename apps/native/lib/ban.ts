// Words of the ban notice on the Me tab. Platform-free (bun-tested).
import type { MeBan } from "@hype/contracts/core";

/** When the ban ends, with the year: "Ends Oct 21, 2027, 18:30". */
export function banEnd(ban: Pick<MeBan, "expiresAt" | "permanent">): string {
	if (ban.permanent || !ban.expiresAt) {
		return "Permanent ban";
	}
	const at = new Date(ban.expiresAt).toLocaleString("en-US", {
		day: "numeric",
		hour: "2-digit",
		hourCycle: "h23",
		minute: "2-digit",
		month: "short",
		year: "numeric",
	});
	return `Ends ${at}`;
}
