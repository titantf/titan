import { formatMoney } from "@/lib/format";

export { formatDate, formatDateTime } from "@/lib/format";

/** Integer cents → "$6.99" (USD; sponsored servers are billed in real money). */
export const usd = (cents: number) => formatMoney(cents / 100, "USD");

export const ticketPath = (n: number) => `/tickets/${n}` as const;
export const adminTicketPath = (n: number) =>
	`/admin/support/tickets/${n}` as const;
