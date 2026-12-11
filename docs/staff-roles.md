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
| Commands manager (`/admin/servers/commands`): add, edit, delete, paste many | master | **admin** | same reasoning as the maps library; moderators can look |
| Events manager (`/admin/events`): approve, reject, restore | mod | mod | a staff rejection needs a reason (sent to the host) and is now in the audit log |
| News manager (`/admin/news`): in-game news | mod | mod | unchanged |
| News manager: publish, unpublish, pin blog posts and patch notes | admin | admin | moderators can look; there is no delete, unpublish takes a post down |
| Subscribers (`/admin/subscribers`): who has Titan Plus, since when, until when | – | admin | no payment amounts in the list; ending a subscription early is root only and needs a reason |

The player-facing comparison on `/apply` (moderator vs admin) is
`apps/web/src/components/apply/staff-roles.ts`; change it with this table.
Admin applications are open to current moderators only
(`services/support/submissions/applications.ts`). `/apply` also takes Hero
applications (legacy apply.php Hero panel): a community title, not a staff
role, so it grants no tool in this table and is open to any player who is not
staff.

The RCON and alerts restriction is deliberate hardening, not an oversight:
moderators keep every moderation tool (bans, reports, tickets, help review,
forum moderation) and the in-game admin menu.
