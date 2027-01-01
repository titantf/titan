// Work package: admin
//
// Admin console: users, roles, bans, alerts, server logs, discord admin, followups.
// Mounted at /api/admin by ./index.ts (pre-wired).
//
//   GET    /alerts                       public  site alerts (global + home) + promo switches
//   PUT    /alerts/:key                  admin   edit an alert
//   PUT    /promos/:key { enabled }      admin   turn a cross-promotion (Renown) on/off
//   GET    /flags, PUT /flags/:key       admin   feature flags (registry + overrides), see ./admin/flags.ts
//   GET    /access, PUT /access/:key     mod     which role may do what; PUT is root (#498), see ./admin/access.ts
//   POST   /preview                      mod     markdown preview
//   GET    /overview                     mod     dashboard counters
//   GET    /overview/series?range=       mod     home charts, KPIs, servers, Team levels week, see ./admin/overview.ts
//   GET    /queues                       mod     counts of the staff review queues
//   GET    /board, POST /board/move      mod     GitHub, forum, tickets and Discord in one board (#497), see ./admin/board.ts
//   GET    /activity?view=team|mine      mod     follow-up activity (team = root); &entry= adds one older log
//   POST   /activity/:id/review          root    request / accept / reject a follow-up
//   POST   /activity/:id/followup        mod     explain one of your own actions
//   GET    /logs, /logs/hostnames        admin   server log browser
//   GET    /users, /users/:id            mod     search + detail
//   POST   /users/:id/ban|unban          mod     bans (Better Auth admin plugin); long bans and
//                                                 unbans of others' bans go to a staff vote
//   /ban-reviews/*                        mod     staff votes on bans, see ./admin/ban-reviews.ts
//   /workshop-reviews/*                   mod     staff votes on submissions, missions and balance (#1824), see ./admin/workshop-reviews.ts
//   GET    /community-votes              mod     community votes to review, oldest first (#393), see ./admin/community-votes.ts
//   /ban-appeals/*                        mod     ban appeals and their decision (#1629), see ./admin/ban-appeals.ts
//   /users/:id/strikes, /strikes/*        mod     strikes for players and staff (#221), see ./admin/strikes.ts
//   /users/:id/trade-bans, /trade-bans/*  mod     trade bans and their appeals (#1695), see ./admin/trade-bans.ts
//   /users/:id/shadow-bans, /shadow-bans/*  mod  shadow bans, staff only (#261), see ./admin/shadow-bans.ts
//   GET    /users/:id/anticheat-detections, /anticheat-detections/:steamId  mod  what the anti-cheat saw (#2911), see ./admin/anticheat-detections.ts
//   GET    /cheater-lists, /users/:id/cheater-lists  mod  public lists of known cheaters (#2907), see ./admin/cheater-lists.ts
//   /trade-ratings/:id/remove  mod     take a trade rating out of the score (#1695), see ./admin/trade-ratings.ts
//   /mission-runs/:id/valid               mod     mark an MvM run invalid or valid again (#1831), see ./admin/mission-runs.ts
//   /ip-bans/*                            mod     IP bans on the game servers, see ./admin/ip-bans.ts
//   GET    /admin-xp, /admin-xp/:userId  mod     staff admin XP and levels (#1164), see ./admin/admin-xp.ts
//   /sponsorships/*                       mod     creator sponsorships (#1363), see ./admin/sponsorships.ts
//   GET    /helpers, /helpers/:id        mod     helpers at the top levels, as candidates (#178), see ./admin/helpers.ts
//   /applications/*                       mod     staff applications (#1363), see ./admin/applications.ts
//   /staff-profile/:userId/*              mod     a staff member's Staff profile view (#1333), see ./admin/staff-profile.ts
//   /partner-servers/*                    admin   partner servers and their keys (#1146), see ./admin/partner-servers.ts
//   /family-photo/*                       admin   the yearly family photo weekend (#385), see ./admin/family-photo.ts
//   /seasonal-events/*                    admin   the big events of the year on /events/seasonal (#144), see ./admin/seasonal-events.ts
//   /hunts/*                              admin   The Hunt (#387), see ./admin/hunts.ts
//   /storms/*                             admin   the network Overcharge Storms (#1973), see ./admin/storms.ts
//   /sponsor-lines/*                      mod     the sponsor line in chat (#99); approving is admin, see ./admin/sponsor-lines.ts
//   /ad-earnings/*                        admin   what ads and sponsors bring in (#953), see ./admin/ad-earnings.ts
//   GET    /retention                     admin   how many players get in, stay and come back (#2091), see ./admin/player-return.ts
//   /chat-replace/*                       mod     the words chat swaps for others (#177), see ./admin/chat-replace.ts
//   /daily-quotes/*                       mod     the quote of the day (#195), see ./admin/daily-quotes.ts
//   POST   /users/:id/revoke-sessions    admin
//   POST   /users/:id/season-excluded    admin   leave out of season standings and rewards (#753, staff log)
//   POST   /users/:id/balance            root    wallet adjustment (ledger reason "admin", Idempotency-Key = ledger ref)
//   /users/:id/move/*                    root    move a player to another Steam account (#246), see ./admin/account-moves.ts
//   GET    /users/:id/creator            mod     creator tag (YouTuber / Twitch Streamer chat prefix)
//   PATCH  /users/:id/creator            admin   set handles; DELETE /users/:id/creator/:platform clears one (staff log)
//   GET    /users/:id/community-titles   mod     community titles (#192), see ./admin/community-titles.ts
//   PUT|DELETE /users/:id/community-titles/:title, POST /community-titles  root  give, take away, add one
//   GET    /staff, PUT|DELETE /staff/:id root    staff roles (manage.php → core RoleGrant)
//   GET    /staff/activity       root    what each staff member did in 7 or 30 days (#242)
//   /feeds/*                      admin   news feeds (RSS bots), see ./admin/feeds.ts
//   GET    /ledger/:id, /ledger/:id/chart  admin  any player's ledger, see ./admin/ledger.ts
//   GET    /economy, /economy/ledger       admin  the whole economy, by country, see ./admin/economy.ts
//   GET, PUT /withdrawals/settings       admin  what a player needs to withdraw metal (#1695), see ./admin/withdrawals.ts
//   /auctions/*                          admin  Titan's own auctions on the Marketplace (#244), see ./admin/auctions.ts
//   GET, PUT /trade-tax                  admin  the tax on player trades (#147), see ./admin/trade-tax.ts
//   GET    /trade-closes                 admin  how Outpost posts closed, per week, see ./admin/trade-closes.ts
//   GET    /email                        admin   staff email (handle@titan.tf → own inbox, Cloudflare Email Routing)
//   PUT|DELETE /email/me, POST /email/me/sync|resend           admin  own address
//   PUT|DELETE /email/users/:userId, POST …/sync|resend       root   anyone's address
//   POST /email/outside/:ruleId/link, DELETE /email/outside/:ruleId root  rules set up outside hype
//
// The owner can change the role of the routes on `requireAccess` (helpers,
// chat-replace, daily-quotes, discord, alerts, promos, family-photo,
// seasonal-events, storms, trade-closes) on /admin/staff/access; the role above is the built-in one.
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
import { RATED_LOG } from "../services/admin/logs";
import { accessAdminRoutes } from "./admin/access";
import { accountMoveRoutes } from "./admin/account-moves";
import { activityRoutes } from "./admin/activity";
import { adEarningsAdminRoutes } from "./admin/ad-earnings";
import { adminXpRoutes } from "./admin/admin-xp";
import { anticheatDetectionRoutes } from "./admin/anticheat-detections";
import { applicationAdminRoutes } from "./admin/applications";
import { auctionsAdminRoutes } from "./admin/auctions";
import { banAppealAdminRoutes } from "./admin/ban-appeals";
import { banReviewRoutes } from "./admin/ban-reviews";
import { boardRoutes } from "./admin/board";
import { chatReplaceAdminRoutes } from "./admin/chat-replace";
import { cheaterListRoutes } from "./admin/cheater-lists";
import { communityTitleRoutes } from "./admin/community-titles";
import { communityVoteRoutes } from "./admin/community-votes";
import { contentRoutes } from "./admin/content";
import { creatorRoutes } from "./admin/creator";
import { dailyQuotesAdminRoutes } from "./admin/daily-quotes";
import { economyAdminRoutes } from "./admin/economy";
import { emailRoutes } from "./admin/email";
import { eventDatesAdminRoutes } from "./admin/event-dates";
import { familyPhotoAdminRoutes } from "./admin/family-photo";
import { feedsRoutes } from "./admin/feeds";
import { flagsAdminRoutes } from "./admin/flags";
import { helperAdminRoutes } from "./admin/helpers";
import { huntsAdminRoutes } from "./admin/hunts";
import { ipBanRoutes } from "./admin/ip-bans";
import { ledgerAdminRoutes } from "./admin/ledger";
import { missionRunRoutes } from "./admin/mission-runs";
import { overviewRoutes } from "./admin/overview";
import { partnerServersAdminRoutes } from "./admin/partner-servers";
import { playerReturnAdminRoutes } from "./admin/player-return";
import { queuesRoutes } from "./admin/queues";
import { roleLevelRoutes } from "./admin/role-levels";
import { adminSearchRoutes } from "./admin/search";
import { seasonalEventsAdminRoutes } from "./admin/seasonal-events";
import { shadowBanRoutes } from "./admin/shadow-bans";
import { isRoot } from "./admin/shared";
import { sponsorLinesAdminRoutes } from "./admin/sponsor-lines";
import { sponsorshipAdminRoutes } from "./admin/sponsorships";
import { staffRoutes } from "./admin/staff";
import { staffProfileRoutes } from "./admin/staff-profile";
import { stormsAdminRoutes } from "./admin/storms";
import { strikeRoutes } from "./admin/strikes";
import { ticketAdminRoutes } from "./admin/tickets";
import { tradeBanRoutes } from "./admin/trade-bans";
import { tradeClosesAdminRoutes } from "./admin/trade-closes";
import { tradeRatingRoutes } from "./admin/trade-ratings";
import { tradeTaxAdminRoutes } from "./admin/trade-tax";
import { usersRoutes } from "./admin/users";
import { withdrawalAdminRoutes } from "./admin/withdrawals";
import { workshopReviewRoutes } from "./admin/workshop-reviews";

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
						? // Of any age, like the list it opens (listTeamActivity).
							ServerLogModel.countDocuments({
								message: { $not: RATED_LOG },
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
	.route("/", boardRoutes)
	.route("/", adminSearchRoutes)
	.route("/", contentRoutes)
	.route("/", flagsAdminRoutes)
	.route("/", accessAdminRoutes)
	.route("/", eventDatesAdminRoutes)
	.route("/", familyPhotoAdminRoutes)
	.route("/", seasonalEventsAdminRoutes)
	.route("/", stormsAdminRoutes)
	.route("/", huntsAdminRoutes)
	.route("/", sponsorLinesAdminRoutes)
	.route("/", accountMoveRoutes)
	.route("/", adEarningsAdminRoutes)
	.route("/", playerReturnAdminRoutes)
	.route("/", chatReplaceAdminRoutes)
	.route("/", dailyQuotesAdminRoutes)
	.route("/", activityRoutes)
	.route("/", usersRoutes)
	.route("/", banReviewRoutes)
	.route("/", workshopReviewRoutes)
	.route("/", communityVoteRoutes)
	.route("/", strikeRoutes)
	.route("/", tradeBanRoutes)
	.route("/", shadowBanRoutes)
	.route("/", anticheatDetectionRoutes)
	.route("/", cheaterListRoutes)
	.route("/", tradeRatingRoutes)
	.route("/", missionRunRoutes)
	.route("/", adminXpRoutes)
	.route("/", partnerServersAdminRoutes)
	.route("/", ipBanRoutes)
	.route("/", creatorRoutes)
	.route("/", roleLevelRoutes)
	.route("/", communityTitleRoutes)
	.route("/", helperAdminRoutes)
	.route("/", sponsorshipAdminRoutes)
	.route("/", applicationAdminRoutes)
	.route("/", banAppealAdminRoutes)
	.route("/", staffRoutes)
	.route("/", staffProfileRoutes)
	.route("/", feedsRoutes)
	.route("/", ledgerAdminRoutes)
	.route("/", economyAdminRoutes)
	.route("/", ticketAdminRoutes)
	.route("/", tradeClosesAdminRoutes)
	.route("/", auctionsAdminRoutes)
	.route("/", tradeTaxAdminRoutes)
	.route("/", withdrawalAdminRoutes)
	.route("/", emailRoutes);
