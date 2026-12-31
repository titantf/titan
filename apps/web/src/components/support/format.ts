import type { TicketThread } from "@hype/contracts/support";

import { formatMoney } from "@/lib/format";

export { formatDate, formatDateTime } from "@/lib/format";

/** Integer cents → "$6.99" (USD; sponsored servers are billed in real money). */
export const usd = (cents: number) => formatMoney(cents / 100, "USD");

/** The saved gateway "Paypal" under the brand's own spelling. */
export const gatewayName = (gateway: string) =>
	gateway === "Paypal" ? "PayPal" : gateway;

/** The player's answers a staff page shows: closing over a newer one is refused. */
export const answersSeen = ({ replies }: Pick<TicketThread, "replies">) =>
	replies.filter((reply) => !reply.staff).length;

export const ticketPath = (n: number) => `/tickets/${n}` as const;
/** A public support topic has its ticket's number (#166). */
export const topicPath = (n: number) => `/support/topics/${n}` as const;
export const adminTicketPath = (n: number) =>
	`/admin/support/tickets/${n}` as const;
