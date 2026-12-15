// Work package: admin
//
// Admin console: users, roles, bans, alerts, server logs, discord admin, followups.
// Mounted at /api/admin by ./index.ts (pre-wired).
//
//   GET    /alerts                       public  site alerts (global + home) + promo switches
//   PUT    /alerts/:key                  admin   edit an alert
//   PUT    /promos/:key { enabled }      admin   turn a cross-promotion (Renown) on/off
//   GET    /flags, PUT /flags/:key       admin   feature flags (registry + overrides), see ./admin/flags.ts
//   POST   /preview                      mod     markdown preview
//   GET    /overview                     mod     dashboard counters
//   GET    /queues                       mod     counts of the staff review queues
//   GET    /activity?view=team|mine      mod     follow-up activity (team = root)
//   POST   /activity/:id/review          root    request / reject a follow-up
//   POST   /activity/:id/followup        mod     explain one of your own actions
//   GET    /logs, /logs/hostnames        admin   server log browser
//   GET    /users, /users/:id            mod     search + detail
//   POST   /users/:id/ban|unban          mod     bans (Better Auth admin plugin); long bans and
//                                                 unbans of others' bans go to a staff vote
//   /ban-reviews/*                        mod     staff votes on bans, see ./admin/ban-reviews.ts
//   POST   /users/:id/revoke-sessions    admin
//   POST   /users/:id/balance            root    wallet adjustment (ledger reason "admin", Idempotency-Key = ledger ref)
//   GET    /users/:id/creator            mod     creator tag (YouTuber / Twitch Streamer chat prefix)
//   PATCH  /users/:id/creator            admin   set handles; DELETE /users/:id/creator/:platform clears one (staff log)
//   GET    /staff, PUT|DELETE /staff/:id root    staff roles (manage.php → core RoleGrant)
//   /feeds/*                      admin   news feeds (RSS bots), see ./admin/feeds.ts
//   GET    /ledger/:id, /ledger/:id/chart  admin  any player's ledger, see ./admin/ledger.ts
//   GET    /economy, /economy/ledger       admin  the whole economy, by country, see ./admin/economy.ts
//   GET    /email                        admin   staff email (handle@titan.tf → own inbox, Cloudflare Email Routing)
//   PUT|DELETE /email/me, POST /email/me/sync|resend           admin  own address
//   PUT|DELETE /email/users/:userId, POST …/sync|resend       root   anyone's address
//   POST /email/outside/:ruleId/link, DELETE /email/outside/:ruleId root  rules set up outside hype
//
// Every mutation takes an `Idempotency-Key` header (idempotent()).
//   GET    /discord/channels             mod
//   POST   /discord/announce             mod     Discord webhook embed
//   POST   /discord/updates              bearer  DISCORD_API_KEY (server-to-server)
import { staffRoleQuery } from "@hype/auth";
import { ServerLogModel, UserModel } from "@hype/db";
import { Hono } from "hono";

import { type AppEnv, currentUser, requireRole } from "../lib/http";
import { describe } from "../lib/route-meta";
import { activityRoutes } from "./admin/activity";
import { banReviewRoutes } from "./admin/ban-reviews";
import { contentRoutes } from "./admin/content";
import { creatorRoutes } from "./admin/creator";
import { economyAdminRoutes } from "./admin/economy";
import { emailRoutes } from "./admin/email";
import { feedsRoutes } from "./admin/feeds";
import { flagsAdminRoutes } from "./admin/flags";
import { ledgerAdminRoutes } from "./admin/ledger";
import { queuesRoutes } from "./admin/queues";
import { isRoot } from "./admin/shared";
import { staffRoutes } from "./admin/staff";
import { ticketAdminRoutes } from "./admin/tickets";
import { usersRoutes } from "./admin/users";

export const adminRoutes = new Hono<AppEnv>()
	/** GET /api/admin/overview — counters for the admin dashboard. */
	.get(
		"/overview",
		describe({ summary: "Admin dashboard counters" }),
		requireRole("mod"),
		async (c) => {
			const me = currentUser(c);
			const week = new Date(Date.now() - 7 * 86_400_000);
			const [myActionRequired, pendingReview, staff, banned, logsThisWeek] =
				await Promise.all([
					ServerLogModel.countDocuments({
						actorId: me.id,
						status: { $in: ["required", "rejected", "not_accepted"] },
					}),
					isRoot(c)
						? ServerLogModel.countDocuments({
								createdAt: { $gte: week },
								status: "submitted",
							})
						: Promise.resolve(0),
					UserModel.countDocuments({ role: staffRoleQuery() }),
					UserModel.countDocuments({ banned: true }),
					ServerLogModel.countDocuments({ createdAt: { $gte: week } }),
				]);
			return c.json({
				banned,
				logsThisWeek,
				myActionRequired,
				pendingReview,
				role: me.role ?? "user",
				staff,
			});
		}
	)
	.route("/", queuesRoutes)
	.route("/", contentRoutes)
	.route("/", flagsAdminRoutes)
	.route("/", activityRoutes)
	.route("/", usersRoutes)
	.route("/", banReviewRoutes)
	.route("/", creatorRoutes)
	.route("/", staffRoutes)
	.route("/", feedsRoutes)
	.route("/", ledgerAdminRoutes)
	.route("/", economyAdminRoutes)
	.route("/", ticketAdminRoutes)
	.route("/", emailRoutes);
