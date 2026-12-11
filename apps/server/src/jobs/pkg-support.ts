// Work package: support — help center content sync, and sponsored server billing jobs (legacy
// external/accounts/src/html/_cron_invoice.php, _cron_cancellation.php and
// _cron_invoice_notification.php, which were hit by an external cron with a
// hardcoded key). All three are idempotent.
import { syncHelpCenter } from "../services/support/help";
import {
	expireOverdueInvoices,
	issueRenewalInvoices,
	sendInvoiceReminders,
} from "../services/support/startups";
import type { Job } from "./types";
import { defineJob } from "./types";

export const supportJobs: Job[] = [
	/** Renewal invoices for servers due within 10 days (one per billing cycle). */
	defineJob({
		name: "sponsored-invoices",
		run: async (ctx) => {
			const result = await issueRenewalInvoices();
			ctx.log("renewal invoices", result);
			return result;
		},
		schedule: "10 * * * *",
	}),
	/** Expire unpaid invoices older than 10 days and cancel lapsed servers. */
	defineJob({
		name: "sponsored-expire-invoices",
		run: async (ctx) => {
			const result = await expireOverdueInvoices();
			ctx.log("expired invoices", result);
			return result;
		},
		schedule: "20 * * * *",
	}),
	/** One payment reminder per unpaid renewal invoice within 7 days of expiry. */
	defineJob({
		name: "sponsored-invoice-reminders",
		run: async (ctx) => {
			const result = await sendInvoiceReminders();
			ctx.log("invoice reminders", result);
			return result;
		},
		schedule: "30 * * * *",
	}),
	/**
	 * Help center content pack (services/support/help/sync): writes the
	 * articles whose pack revision is newer than the stored copy, else no-op.
	 */
	defineJob({
		name: "help-center-sync",
		run: async (ctx) => {
			const result = await syncHelpCenter();
			ctx.log("help center sync", { ...result });
			return result;
		},
		schedule: "5,35 * * * *",
	}),
];
