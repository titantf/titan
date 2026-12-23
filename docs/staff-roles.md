# Staff role matrix

Site roles are `user < mod < admin < root` (`packages/auth/src/lib/roles.ts`),
derived from the core `RoleGrant` (`o` mod, `b` admin, `z` root; see
`docs/CONVENTIONS.md` → Staff roles). A grant with an expiry stops working on
the first request after it (`requireRole` → `staffGrantExpired`); the hourly
`core-expire-role-grants` job demotes every expired staff role that is still
applied. Every staff mutation requires an `Idempotency-Key`
(`routes/admin/staff-mutations.test.ts`) and is written to the staff audit log
(`/admin/logs`), with amounts, targets and the reason for consequential
actions.

| Tool | Legacy | Hype | Why |
|---|---|---|---|
| Users: search, detail, ban, unban (lifts website **and** in-game bans), ban history | mod | mod | unchanged; unban needs a reason |
| Strikes (on the player's admin page, `!strike` in game) | (new) | mod | only below your own role and never the owner; needs a reason; the third (a root setting) bans for good and takes a staff member's rights; staff strikes show to higher roles only; taking back someone else's strike is admin, and staff whose role covers some servers can not decide a permanent ban |
| Sign a user out everywhere | admin | admin | needs a reason |
| Adjust balances, Titan+ / gem / credit grants, promo codes | master | root | money; the recipient is confirmed by name first |
| Staff roles (`/admin/staff`) | master | root | removing a role needs a reason |
| Staff email (`/admin/email`): an @titan.tf address forwarded by Cloudflare Email Routing | – | admin (own) / root (everyone's) | admins set, check and remove only their own; rules set up by hand in Cloudflare are shown to owners only and deleted only when an owner types the handle; every change is in the audit log with the destination masked |
| Titanium distributor | mod | admin | a grant to oneself or an alt could be sold on the market; **self-grants are refused** (another admin grants it) |
| Challenge Factory | mod | mod (limited) / root | mods: event-code packs only, finite uses (1–1000), at most 5 of a reward item, no gift cards / Titan+ passes / EXP packs (they mint value and the pack goes live at once); root: everything, packs start disabled |
| Order queue (deliver / fail / refund) | admin | admin | per row type, confirmed with the order count and gems refunded |
| **RCON** (`/admin/servers/rcon`) | mod or admin | **admin** | arbitrary console commands on every game server (cvars, plugin reloads, kicks/bans without the Game API checks); moderators use the in-game admin menu and the website ban tools instead |
| **Site alerts** (`/admin/alerts`) | mod or admin | **admin** | site-wide banners on every page; moderators ask an admin, or post to Discord with `/admin/discord` |
| Discord announcements (`/admin/discord`) | mod | mod | mentions disabled |
| Help topics delete, article reject | admin / mod | admin / mod | need a reason (sent to the article's author) |
| Contract restock, contract tasks and rewards, campaign rewards | admin | admin | restock needs a reason; reward and task edits are audited with every item and quantity |
| Player jobs: approve, reject, take down (`/admin/progression/player-contracts`) | (new) | mod | need a reason; no credits are minted (reject refunds pool and fee, take down refunds the unpaid escrow), so moderators can act on reports at once |
| Game API trust tiers | – | admin | a trust change needs a reason |
| Sponsored servers: next billing cycle | master | root | needs a reason |
| Waiting counts in the console (`GET /api/admin/queues`) | – | mod | counts only: open tickets, events to review, open map requests, help articles to review |
| Posts manager (`/admin/posts`): list, remove, restore activity posts, comments and profile comments | mod (delete only) | mod | remove and restore need a reason; staff cannot act on content by someone of equal or higher role (root can); content its own author deleted is shown but cannot be restored |
| Forum manager (`/admin/forum`): list threads and replies, remove, restore, lock, pin, change a thread's categories | admin for lock and pin, mod for delete | **mod** | lock and pin moved from admin to mod: moderators keep forum moderation; every change is in the audit log with before and after |
| Forum categories: add, edit, delete, reorder | admin | admin | unchanged; reorder is new |
| Maps manager (`/admin/servers/maps`): answer map requests | mod | mod | a rejection needs a note to the player |
| Maps library: add, rename, set thumbnail, delete | master | **admin** | content, not money, and every change is logged; moderators can look |
| Server templates (`/admin/servers/templates`): map pool, plugin pack, settings and mode packs as one, the servers that load it | (new) | **admin** | decides what game servers play and run; an edit reaches the servers at their next map change; every change is logged and can be taken back to an older version; a server is on one template at most; moderators can look |
| Mission pools (`/admin/servers/mission-pools`): Mann vs. Machine missions on or off for all servers, a template or one server | (new) | **admin** | decides what game servers play; every save is logged and can be taken back to an older version; moderators can look |
| Map pools (`/admin/servers/map-pools`): maps and missions per pool, servers that play it | (new) | **admin** | decides what game servers play; every save is logged and can be taken back to an older version; moderators can look |
| Mode packs and server configs (`/admin/servers/configs`): plugins, settings and match rules for all servers, a pack, one server or one map | (new) | **admin** | decides how game servers play; every save is logged and can be taken back to an older version; secrets and console commands are refused, and nothing is sent to a game server; moderators can look |
| Plugins (`/admin/servers/plugins`): each server's plugins as it last reported them, switched on or off per server | (new) | **admin** | decides what game servers run; a switch applies at the next map change and is logged; core plugins (titan-api, titan-server) cannot be switched off; moderators can look |
| Game server machines (`/admin/servers/hosts`): power state, resource use, console, power, files and backups of a server, through its panel | (new) | **admin** (restore or delete a backup: **root**) | reaches the machine a game server runs on; moderators can see status only; every change is logged; stop and restart are refused while players are on unless forced with a reason; files with keys or passwords are never shown; nothing is connected, and a connected server stays read only, until the Titan server is set up for it |
| Commands manager (`/admin/servers/commands`): add, edit, delete, paste many | master | **admin** | same reasoning as the maps library; moderators can look |
| Events manager (`/admin/events`): approve, reject, restore | mod | mod | a staff rejection needs a reason (sent to the host) and is now in the audit log |
| News manager (`/admin/news`): in-game news | mod | mod | unchanged |
| News manager: publish, unpublish, pin blog posts | admin | admin | moderators can look; there is no delete, unpublish takes a post down; patch notes are a read-only archive |
| Subscribers (`/admin/subscribers`): who has Titan Plus, since when, until when | – | admin | no payment amounts in the list; ending a subscription early is root only and needs a reason |

The player-facing comparison on `/apply` (moderator vs admin) is
`apps/web/src/components/apply/staff-roles.ts`; change it with this table.
Admin comes after moderator: its application is open to current moderators only
(`services/support/submissions/applications.ts`), and the server also asks for
a moderator's record (`packages/contracts/src/staff-eligibility.ts`, #1509):

| | Moderator | Admin |
|---|---|---|
| Time as a moderator | – | 90 days |
| Reports, tickets and appeals handled in the last 30 days | – | 2 |
| Hours on Titan servers | 100 | 300 |
| Days played in the last 30 days | 8 | 12 |
| Level | 10 | 50 |
| Account age | 30 days | 90 days |
| Discord linked | yes | yes |
| Time without a ban | 90 days | 180 days |

Time as a moderator counts from `RoleGrant.staffSince`, set when the role is
given and cleared when it is removed; a role that ran out starts again. Handled
work is the Team XP ledger's report and appeal rows that were not taken back. `/apply` also takes Hero
applications (legacy apply.php Hero panel): a community title, not a staff
role, so it grants no tool in this table and is open to any player who is not
staff.

The RCON and alerts restriction is deliberate hardening, not an oversight:
moderators keep every moderation tool (bans, reports, tickets, help review,
forum moderation) and the in-game admin menu.
