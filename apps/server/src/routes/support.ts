// Work package: support
//
// Sponsored servers (startups/invoices), support tickets, reports, applications,
// sponsorship, help center. Mounted at /api/support by ./index.ts (pre-wired).
//
//   /tickets/**        own tickets              (support.php, tickets.php, ticket.php)
//   /reports/**        player/bug/content reports (report.php, report_*.php)
//   /applications/**   staff applications       (apply.php)
//   /candidates/**     public candidate board and player support (new)
//   /sponsorships/**   YouTube sponsorships     (sponsorship.php)
//   /help/**           help center              (support.php help, help*.php, *_article*.php)
//   /startups/**       sponsored servers        (startups.php, external/accounts *)
//   /admin/**          staff consoles           (tickets.php, external/admin *, review.php, rss_tickets.php)
//   /meta              static form data (ticket categories)
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { TICKET_CATEGORY_GROUPS } from "../services/support/categories";
import { supportAdminRoutes } from "./support/admin";
import { applicationRoutes, candidateRoutes } from "./support/applications";
import { helpRoutes } from "./support/help";
import { reportReviewRoutes } from "./support/report-review";
import { startupRoutes } from "./support/startups";
import { reportRoutes, sponsorshipRoutes } from "./support/submissions";
import { ticketRoutes } from "./support/tickets";

export const supportRoutes = new Hono<AppEnv>()
	.get("/meta", (c) => c.json({ ticketCategories: TICKET_CATEGORY_GROUPS }))
	.route("/tickets", ticketRoutes)
	.route("/reports", reportRoutes)
	.route("/applications", applicationRoutes)
	.route("/candidates", candidateRoutes)
	.route("/sponsorships", sponsorshipRoutes)
	.route("/help", helpRoutes)
	.route("/startups", startupRoutes)
	.route("/admin", supportAdminRoutes)
	.route("/admin", reportReviewRoutes);
