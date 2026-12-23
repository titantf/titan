// Legacy titan.tf URLs the web app keeps answering (next.config.ts
// `redirects()`); unit-tested in legacy-redirects.test.ts. The legacy
// sources themselves are listed in legacy-sources.ts.
import { CONTRACTS_PATH_REDIRECTS } from "./legacy-redirects-contracts";
import { UNIVERSE_REDIRECTS } from "./legacy-redirects-universe";

/** Off-site targets linked from the web app and the docs. */
export const EXTERNAL_LINKS = {
	/** The community Discord (the legacy `/discord` short link's invite). */
	discord: "https://discord.gg/VxPwYfXduh",
	/** Steam group. */
	steamGroup: "https://steamcommunity.com/groups/titantf",
} as const;

/**
 * Off-site targets of the legacy short links, as the legacy nginx vhost
 * redirected them.
 */
const SHORT_LINK_TARGETS = {
	attackOnTeufort: "https://steamcommunity.com/groups/attackonteufort",
	discord: EXTERNAL_LINKS.discord,
	instagram: "https://instagram.com/titan.tf",
	issues: "https://github.com/TitanTF/Issue-Tracking",
	manual: "https://mods.titan.tf",
	twitter: "https://twitter.com/titan_tf",
	youtube: "https://www.youtube.com/channel/UCidnuVSyHsrmDav_zoD0YtQ",
} as const;

/**
 * [legacy path, current path]: every destination is an existing route (or
 * an `/api` path the API rewrite serves). Order matters: Next uses the first
 * matching source.
 */
export const LEGACY_REDIRECTS: [string, string][] = [
	["/index", "/"],
	// The legacy /about (the old site's statistics) is the landing page now
	// (app/(site)/about, titan#452).
	["/profile", "/profiles"],
	["/id/:key", "/profiles/:key"],
	["/p/:key", "/profiles/:key"],
	["/user/:key", "/profiles/:key"],
	["/post", "/activity"],
	["/posts", "/activity"],
	["/post/:id", "/activity/:id"],
	["/posts/:id", "/activity/:id"],
	// Pages folded into another one (12 Dec 2026): the /blog and /patches
	// lists are the /updates hub filtered to their type, /home is the
	// activity timeline. The detail pages (/blog/<id>, /patches/<n>) stay.
	["/blog", "/updates?type=blog"],
	["/patches", "/updates?type=patch"],
	["/home", "/activity"],
	// The one Contracts page (#62, 21 Dec 2026): the old quests, challenges
	// and LAW modules addresses lead to it and its tabs.
	...CONTRACTS_PATH_REDIRECTS,
	// Parties are a tab of Servers (13 Dec 2026); /lfg was their old address.
	["/lfg", "/servers/parties"],
	["/lfg/new", "/servers/parties/new"],
	// Duplicates merged (13 Dec 2026): factions are guilds, and "your votes"
	// and "your trade posts" are tabs of their boards (trade posts live in the
	// Outpost since #1356).
	["/factions", "/guilds"],
	["/docs/community/factions", "/docs/community/guilds"],
	["/votes/my", "/votes?scope=mine"],
	["/market/posts/mine", "/market?tab=tf2&kind=titan&show=mine"],
	// The HUD builder is a tab of Studio (18 Dec 2026, #742). Only the page
	// itself: /hud/tf2/* are the builder's pictures (public/hud). Next keeps
	// the query string.
	["/hud", "/studio/hud"],
	// Studio's tools moved from /sfm to /studio/<tool> (21 Dec 2026, #1293).
	// Next keeps the query string: a film link carries its loadout in it
	// (components/tf2/loadout-link.ts).
	["/sfm", "/studio/film"],
	["/sfm/hud", "/studio/hud"],
	["/sfm/missions", "/studio/missions"],
	["/sfm/:path+", "/studio/film"],
	// The community picture wall (the old weare.titan.tf).
	["/gallery", "/weare"],
	["/we-are-titan", "/weare"],
	["/blogs", "/updates?type=blog"],
	["/blogs/new", "/blog/new"],
	// blogs/<n> is the blog post with legacy id n (legacy home page links).
	["/blogs/:id", "/blog/:id"],
	["/patch", "/updates?type=patch"],
	// Patch notes are a read-only archive (#1421).
	["/patch/new", "/updates?type=patch"],
	// 97 and the dotted 2.1.97 are both patch numbers.
	["/patch/:number(\\d[\\d.]*)", "/patches/:number"],
	["/event/:id", "/events/:id"],
	["/coinflip", "/arcade/coinflips"],
	["/coinflips", "/arcade/coinflips"],
	["/coinflip/:number(\\d+)", "/arcade/coinflips/:number"],
	["/coinflips/:number(\\d+)", "/arcade/coinflips/:number"],
	["/superjackpot", "/arcade/jackpot"],
	["/lottery", "/arcade/lottery"],
	["/breakthesafe", "/arcade/breakthesafe"],
	["/bts", "/arcade/breakthesafe"],
	["/safe", "/arcade/breakthesafe"],
	["/giveaway", "/arcade/giveaways"],
	["/giveaways", "/arcade/giveaways"],
	["/giveaway/:id", "/arcade/giveaways/:id"],
	["/giveaways/:id", "/arcade/giveaways/:id"],
	// Chests open in the inventory (#1335, 22 Dec 2026).
	["/chests", "/inventory?category=Chest"],
	["/arcade/chests", "/inventory?category=Chest"],
	["/cards", "/inventory/cards"],
	["/loadouts", "/loadout"],
	// The Gems exchange is the Bank (#1335, 22 Dec 2026). The game's menus and
	// old notifications still open /gems; Next keeps the query string.
	["/gems/:path*", "/bank/:path*"],
	["/gift", "/gifts"],
	["/donate", "/plus"],
	["/marketplace", "/market"],
	["/trade", "/trading"],
	["/trade/:path*", "/trading"],
	["/exchange", "/bank"],
	["/exchange/:path*", "/bank"],
	["/countries", "/leaderboards/countries"],
	["/dbl", "/leaderboards/dodgeball"],
	// Couples became a tab of the leaderboards (Dec 2026); Next adds the
	// old page's own query (search, order, page) to the destination's.
	["/couple", "/leaderboards?tab=couples"],
	["/couples", "/leaderboards?tab=couples"],
	["/couples/:path*", "/leaderboards?tab=couples"],
	["/server", "/servers"],
	["/server/:region", "/servers/:region"],
	["/disconnects", "/servers/disconnects"],
	// Random server is a card on the one Play page (13 Dec 2026).
	["/servers/random", "/servers"],
	["/world", "/worldmap"],
	["/forums", "/forum"],
	["/forums/new", "/forum/new"],
	["/forum/threads/:id", "/forum/thread/:id"],
	["/forums/thread/:id", "/forum/thread/:id"],
	["/forums/threads/:id", "/forum/thread/:id"],
	["/forums/category/:id", "/forum/category/:id"],
	// Edit pages take ObjectIds only; the detail page resolves a legacy id
	// and links to its editor.
	["/events/edit/:id", "/events/:id"],
	["/vote", "/votes"],
	["/votes/edit/:id", "/votes/:id"],
	["/workshop/my", "/workshop?scope=mine"],
	["/workshop/edit/:id", "/workshop/:id"],
	// Creator sponsorship (the YouTube programme).
	["/sponsor", "/sponsorship"],
	["/sponsorships", "/sponsorship"],
	// Sponsored servers live under /servers/sponsored (#672, 20 Dec 2026):
	// /startups was their address until then, /sponsored on the legacy site.
	// Next keeps the query string. The questions are a part of the page.
	["/startups", "/servers/sponsored"],
	["/startups/faq", "/servers/sponsored#faq"],
	["/startups/order", "/servers/sponsored/order"],
	["/startups/servers", "/servers/sponsored/servers"],
	["/startups/servers/:number(\\d+)", "/servers/sponsored/servers/:number"],
	["/startups/billing", "/servers/sponsored/billing"],
	["/startups/invoices/:number(\\d+)", "/servers/sponsored/invoices/:number"],
	[
		"/startups/invoices/:number(\\d+)/print",
		"/servers/sponsored/invoices/:number/print",
	],
	["/sponsored", "/servers/sponsored"],
	["/sponsored/faq", "/servers/sponsored#faq"],
	["/sponsored/order", "/servers/sponsored/order"],
	["/sponsored/servers", "/servers/sponsored/servers"],
	["/sponsored/server/:number(\\d+)", "/servers/sponsored/servers/:number"],
	["/sponsored/servers/:number(\\d+)", "/servers/sponsored/servers/:number"],
	["/sponsored/billing", "/servers/sponsored/billing"],
	["/sponsored/invoice/:number(\\d+)", "/servers/sponsored/invoices/:number"],
	[
		"/sponsored/print/:number(\\d+)",
		"/servers/sponsored/invoices/:number/print",
	],
	["/support/tickets", "/tickets"],
	["/support/tickets/:number(\\d+)", "/tickets/:number"],
	// Printed in game chat by the legacy report plugin.
	["/support/ticket/:number(\\d+)", "/tickets/:number"],
	["/support/new", "/tickets/new"],
	["/report", "/support/report"],
	["/reports", "/support/report"],
	["/application", "/apply"],
	["/applications", "/apply"],
	// The old site's "Jobs" link (#555): staff openings are the applications
	// page now.
	["/jobs", "/apply"],
	["/careers", "/apply"],
	["/affiliate", "/referrals"],
	["/affiliates", "/referrals"],
	["/referral", "/referrals"],
	["/help/topic", "/help"],
	["/help/topic/:topic", "/help/topics/:topic"],
	["/help/edit/:number(\\d+)", "/help/article/:number/edit"],
	["/help/article/edit/:number(\\d+)", "/help/article/:number/edit"],
	["/support/article/:number(\\d+)", "/help/article/:number"],
	// Legacy short link to the crash troubleshooting article.
	["/crash", "/help/article/11"],
	["/rule", "/rules"],
	["/roc", "/rules"],
	["/statistics", "/stats"],
	["/tos", "/terms"],
	["/notifications/:path+", "/notifications"],
	["/session", "/settings/sessions"],
	["/account", "/settings"],
	["/payments", "/billing"],
	// The navbar colour palette is picked in the customization settings.
	["/colors", "/settings/customization"],
	// The random gradient easter egg; nothing linked it, people typed it.
	["/gradients", "/gradient"],
	["/gradient.php", "/gradient"],
	// RSS feeds: readers and Discord relays subscribed to the legacy URLs.
	["/rss_activity", "/api/social/rss/activity"],
	["/rss_activity.php", "/api/social/rss/activity"],
	["/rss_blogs", "/api/social/rss/blogs"],
	["/rss_blogs.php", "/api/social/rss/blogs"],
	["/rss_forum", "/api/forum/rss"],
	["/rss_forum.php", "/api/forum/rss"],
	["/rss_patches", "/api/social/rss/patches"],
	["/rss_patches.php", "/api/social/rss/patches"],
	// Staff tools.
	["/mod", "/admin"],
	["/admin/activity", "/admin"],
	["/addmaps", "/admin/servers/maps"],
	["/addcommands", "/admin/servers/commands"],
	["/configure", "/admin/servers/version"],
	["/edit", "/admin/commerce"],
	["/manage", "/admin/staff"],
	["/manage/:id", "/admin/staff"],
	["/admin/alert", "/admin/alerts"],
	["/admin/event", "/admin/events"],
	["/admin/help", "/admin/support/help"],
	["/admin/rcon", "/admin/servers/rcon"],
	["/admin/orders", "/admin/commerce/orders"],
	// Legacy numeric user id; the per-player page takes an ObjectId.
	["/admin/orders/:id", "/admin/commerce/orders"],
	["/ticket", "/admin/support/tickets"],
	[
		"/admin/startups/invoices/edit/:number(\\d+)",
		"/admin/support/invoices/:number",
	],
	["/admin/startups/invoices/new", "/admin/support/invoices/new"],
	["/admin/startups/invoices", "/admin/support/invoices"],
	[
		"/admin/startups/servers/edit/:number(\\d+)",
		"/admin/support/servers/:number",
	],
	["/admin/startups/servers", "/admin/support/servers"],
	// The old DLC short links (GitHub Titan-DLC and Ultimate-Content-Pack,
	// retired 11 Dec 2026): Titan content now comes in game or from Titan
	// Desktop, both explained on /downloads.
	["/dlc", "/downloads"],
	["/ucp", "/downloads"],
	// The word people type for it (#1441); the launcher is on /downloads.
	["/launcher", "/downloads"],
	// The old Titan Universe guide: the docs are the one guide (#1508).
	...UNIVERSE_REDIRECTS,
];

/**
 * [legacy short link, off-site destination]: short links the old site and
 * its accounts portal handed out (titan.tf/dlc, titan.tf/discord, ...).
 */
export const EXTERNAL_REDIRECTS: [string, string][] = [
	["/steam", EXTERNAL_LINKS.steamGroup],
	["/steamgroup", EXTERNAL_LINKS.steamGroup],
	["/aot", SHORT_LINK_TARGETS.attackOnTeufort],
	["/dc", SHORT_LINK_TARGETS.discord],
	["/discord", SHORT_LINK_TARGETS.discord],
	["/ig", SHORT_LINK_TARGETS.instagram],
	["/instagram", SHORT_LINK_TARGETS.instagram],
	["/bug", SHORT_LINK_TARGETS.issues],
	["/bugs", SHORT_LINK_TARGETS.issues],
	["/issue", SHORT_LINK_TARGETS.issues],
	["/issues", SHORT_LINK_TARGETS.issues],
	["/manual", SHORT_LINK_TARGETS.manual],
	["/twt", SHORT_LINK_TARGETS.twitter],
	["/twitter", SHORT_LINK_TARGETS.twitter],
	["/yt", SHORT_LINK_TARGETS.youtube],
	["/youtube", SHORT_LINK_TARGETS.youtube],
];
