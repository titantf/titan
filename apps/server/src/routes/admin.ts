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
//   GET    /overview/series?range=       mod     home charts, KPIs, servers, Team levels week, see ./admin/overview.ts
//   GET    /queues                       mod     counts of the staff review queues
//   GET    /activity?view=team|mine      mod     follow-up activity (team = root)
//   POST   /activity/:id/review          root    request / reject a follow-up
//   POST   /activity/:id/followup        mod     explain one of your own actions
//   GET    /logs, /logs/hostnames        admin   server log browser
//   GET    /users, /users/:id            mod     search + detail
//   POST   /users/:id/ban|unban          mod     bans (Better Auth admin plugin); long bans and
//                                                 unbans of others' bans go to a staff vote
//   /ban-reviews/*                        mod     staff votes on bans, see ./admin/ban-reviews.ts
//   /users/:id/strikes, /strikes/*        mod     strikes for players and staff (#221), see ./admin/strikes.ts
//   /ip-bans/*                            mod     IP bans on the game servers, see ./admin/ip-bans.ts
//   GET    /admin-xp, /admin-xp/:userId  mod     staff admin XP and levels (#1164), see ./admin/admin-xp.ts
//   /sponsorships/*                       mod     creator sponsorships (#1363), see ./admin/sponsorships.ts
//   /applications/*                       mod     staff applications (#1363), see ./admin/applications.ts
//   /staff-profile/:userId/*              mod     a staff member's Staff profile view (#1333), see ./admin/staff-profile.ts
//   /partner-servers/*                    admin   partner servers and their keys (#1146), see ./admin/partner-servers.ts
//   /seasonal-events/*                    admin   the big events of the year on /events/seasonal (#144), see ./admin/seasonal-events.ts
//   /sponsor-lines/*                      mod     the sponsor line in chat (#99); approving is admin, see ./admin/sponsor-lines.ts
//   POST   /users/:id/revoke-sessions    admin
//   POST   /users/:id/season-excluded    admin   leave out of season standings and rewards (#753, staff log)
//   POST   /users/:id/balance            root    wallet adjustment (ledger reason "admin", Idempotency-Key = ledger ref)
//   GET    /users/:id/creator            mod     creator tag (YouTuber / Twitch Streamer chat prefix)
//   PATCH  /users/:id/creator            admin   set handles; DELETE /users/:id/creator/:platform clears one (staff log)
//   GET    /staff, PUT|DELETE /staff/:id root    staff roles (manage.php → core RoleGrant)
//   /feeds/*                      admin   news feeds (RSS bots), see ./admin/feeds.ts
//   GET    /ledger/:id, /ledger/:id/chart  admin  any player's ledger, see ./admin/ledger.ts
//   GET    /economy, /economy/ledger       admin  the whole economy, by country, see ./admin/economy.ts
//   GET    /trade-closes                 admin  how Outpost posts closed, per week, see ./admin/trade-closes.ts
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
import { adminXpRoutes } from "./admin/admin-xp";
import { applicationAdminRoutes } from "./admin/applications";
import { banReviewRoutes } from "./admin/ban-reviews";
import { contentRoutes } from "./admin/content";
import { creatorRoutes } from "./admin/creator";
import { economyAdminRoutes } from "./admin/economy";
import { emailRoutes } from "./admin/email";
import { eventDatesAdminRoutes } from "./admin/event-dates";
import { feedsRoutes } from "./admin/feeds";
import { flagsAdminRoutes } from "./admin/flags";
import { ipBanRoutes } from "./admin/ip-bans";
import { ledgerAdminRoutes } from "./admin/ledger";
import { overviewRoutes } from "./admin/overview";
import { partnerServersAdminRoutes } from "./admin/partner-servers";
import { queuesRoutes } from "./admin/queues";
import { roleLevelRoutes } from "./admin/role-levels";
import { adminSearchRoutes } from "./admin/search";
import { seasonalEventsAdminRoutes } from "./admin/seasonal-events";
import { isRoot } from "./admin/shared";
import { sponsorLinesAdminRoutes } from "./admin/sponsor-lines";
import { sponsorshipAdminRoutes } from "./admin/sponsorships";
import { staffRoutes } from "./admin/staff";
import { staffProfileRoutes } from "./admin/staff-profile";
import { strikeRoutes } from "./admin/strikes";
import { ticketAdminRoutes } from "./admin/tickets";
import { tradeClosesAdminRoutes } from "./admin/trade-closes";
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
	.route("/", overviewRoutes)
	.route("/", queuesRoutes)
	.route("/", adminSearchRoutes)
	.route("/", contentRoutes)
	.route("/", flagsAdminRoutes)
	.route("/", eventDatesAdminRoutes)
	.route("/", seasonalEventsAdminRoutes)
	.route("/", sponsorLinesAdminRoutes)
	.route("/", activityRoutes)
	.route("/", usersRoutes)
	.route("/", banReviewRoutes)
	.route("/", strikeRoutes)
	.route("/", adminXpRoutes)
	.route("/", partnerServersAdminRoutes)
	.route("/", ipBanRoutes)
	.route("/", creatorRoutes)
	.route("/", roleLevelRoutes)
	.route("/", sponsorshipAdminRoutes)
	.route("/", applicationAdminRoutes)
	.route("/", staffRoutes)
	.route("/", staffProfileRoutes)
	.route("/", feedsRoutes)
	.route("/", ledgerAdminRoutes)
	.route("/", economyAdminRoutes)
	.route("/", ticketAdminRoutes)
	.route("/", tradeClosesAdminRoutes)
	.route("/", emailRoutes);
