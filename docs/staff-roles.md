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
| Staff audit log (`/admin/logs`): read it, undo an action from it | mod or admin (read) | admin | undo needs a reason, is logged and works once per entry, and not after staff changed the same thing again or on an action by a higher role; covers removed posts, comments and forum content, thread lock, pin, archive and categories, trade bans, address-only IP bans and feature flags. Entries from before undo existed have no button |
| Strikes (on the player's admin page, `!strike` in game) | (new) | mod | only below your own role and never the owner; needs a reason; the third (a root setting) bans for good and takes a staff member's rights; staff strikes show to higher roles only; taking back someone else's strike is admin, and staff whose role covers some servers can not decide a permanent ban |
| Sign a user out everywhere | admin | admin | needs a reason |
| Adjust balances, Titan+ / gem / credit payments recorded by hand, promo codes | master | root | money; the recipient is confirmed by name first |
| Staff roles (`/admin/staff`) | master | root | removing a role needs a reason |
| Community titles (on the player's admin page): Community Manager, Discord Manager, Stats Rebalancer, Workshop Manager, Map Designer, SFM Artist and any the owners add | (new) | root (moderators can look) | a label on the profile and in chat, not a staff role: it opens no tool in this table and gives no rights in game; giving, taking away and adding one need a reason and go in the staff audit log; nobody gives one to themselves, and it cannot be traded, sold or made another way |
| Staff activity (`/admin/staff/activity`): actions by type, last action, hours on the servers and open follow-ups of everyone on the team | (new) | root | it compares people; read only |
| **Staff access** (`/admin/staff/access`): which role may do what, and the lowest role of 13 features (the list is `packages/contracts/src/staff-access.ts`) | (new) | mod (read) / **root** (change and undo) | the features on that list start with the role in this table, and an owner can change it with a reason; every change is in the staff log; owners always keep access, and while the saved roles can't be read those features are open to owners only; staff roles, payments, money settings, secrets, RCON and this page itself are not on the list, so nobody can hand them out |
| Staff email (`/admin/email`): an @titan.tf address forwarded by Cloudflare Email Routing | – | admin (own) / root (everyone's) | admins set, check and remove only their own; the address ends with the role (at once when an owner changes it, else within the hour); rules set up by hand in Cloudflare are shown to owners only and deleted only when an owner types the handle; every change is in the audit log with the destination masked |
| Give Titanium items (`/admin/titanium`) | mod | admin | a grant to oneself or an alt could be sold on the market; **self-grants are refused** (another admin grants it) |
| Campaigns (`/admin/campaigns`) | mod | mod (limited) / root | mods: event-code packs only, finite uses (1–1000), at most 5 of a reward item, no gift cards / Titan+ passes / EXP packs (they mint value and the pack goes live at once); root: everything, packs start disabled; admin: the reward limit per player, day and week (mods read it), needs a reason; written to the staff log |
| Order queue (deliver / fail / refund) | admin | admin | per row type, confirmed with the order count and gems refunded |
| **RCON** (`/admin/servers/rcon`) | mod or admin | **admin** | arbitrary console commands on every game server (cvars, plugin reloads, kicks/bans without the Game API checks); moderators use the in-game admin menu and the website ban tools instead |
| **Site alerts** (`/admin/alerts`) | mod or admin | **admin** | site-wide banners on every page; moderators ask an admin, or post to Discord with `/admin/discord` |
| Discord announcements (`/admin/discord`) | mod | mod | mentions disabled |
| Contract restock, contract tasks and rewards, campaign rewards | admin | admin | restock needs a reason; reward and task edits are audited with every item and quantity |
| Player bounties: approve, reject, take down (`/admin/progression/player-bounties`) | (new) | mod | need a reason; no credits are minted (reject refunds pool and fee, take down refunds the unpaid escrow), so moderators can act on reports at once |
| Workshop votes (`/admin/workshop-reviews`): vote on every Workshop submission, Mission Maker mission and weapon balance change | (new) | mod (settings and overdue ones: **root**) | nobody accepts or declines alone and the creator never votes, whatever their role; each side needs 30% of the voters and at least 2; what goes live is set by root (items) or an admin (missions, balance) and clears the votes given so far |
| Community votes to review (`/admin/workshop-reviews/votes`): accept or close | mod | mod | one moderator is enough; closing takes a reason, shown on the vote; both end voting and tell the player who made it |
| End a player hire job (`/admin/progression/hire`) | – | mod | fair split, needs a reason; the fee is root, needs a reason |
| Weekly community goal (`/admin/progression/community-goal`) | (new) | **admin** | needs a reason; a goal players already passed is met at once and pays its chests; can also set the boost a goal unlocks (#335) |
| Black vs White (`/admin/black-vs-white`) | (new) | **admin** | starts, ends and calls off the tug of war; ending or calling off needs a reason; the winning side gets the campaign contract picked at the start (#380) |
| Bonus on the open safe (`/arcade/breakthesafe`, Set bonus) | (new) | **admin** | credits for whoever cracks that safe, not for a player staff pick; at most $50,000, needs a reason, asks to confirm it's you, and is logged with the old and new amount (#382) |
| Remove a challenge card (`/admin/progression/challenge-cards`) | – | mod | needs a reason; cards give nothing, so nothing is taken back; written to the audit log |
| Maniac titles (`/admin/progression/maniacs`): the numbers behind the titles of the most active players, and the switch that gives them out | (new) | **admin** | decides who gets titles and Discord roles; off until an admin switches it on; needs a reason and is logged with the old and new numbers |
| Game API trust tiers | – | admin | a trust change needs a reason |
| Sponsored servers: next billing cycle | master | root | needs a reason |
| Waiting counts in the console (`GET /api/admin/queues`) | – | mod | counts only: open tickets, events to review, open map requests |
| Posts manager (`/admin/posts`): list, remove, restore activity posts, comments and profile comments | mod (delete only) | mod | remove and restore need a reason; staff cannot act on content by someone of equal or higher role (root can); content its own author deleted is shown but cannot be restored |
| Forum manager (`/admin/forum`): list threads and replies, remove, restore, lock, pin, change a thread's categories | admin for lock and pin, mod for delete | **mod** | lock and pin moved from admin to mod: moderators keep forum moderation; every change is in the audit log with before and after |
| Forum categories: add, edit, delete, reorder | admin | admin | unchanged; reorder is new |
| Maps manager (`/admin/servers/maps`): answer map requests | mod | mod | a rejection needs a note to the player |
| Maps library: add, rename, set thumbnail, delete | master | **admin** | content, not money, and every change is logged; moderators can look |
| Server templates (`/admin/servers/templates`): map pool, mission pool, plugins, settings and game modes, a tab each, the servers that load it, and if sponsors may pick it. Also all servers (`/admin/servers/templates/all`) and each game mode (`/admin/servers/templates/modes/<id>`): plugins and settings for its maps | (new) | **admin** | decides what game servers play and run; an edit reaches the servers at their next map change; every change is logged and can be taken back to an older version; the last change of its servers has an undo; a server is on one template at most; secrets and console commands are refused; moderators can look |
| Mission pools (`/admin/servers/mission-pools`): Mann vs. Machine missions on or off for all servers, a template or one server, and the upload of one mission file for a map that is there already | (new) | **admin** | decides what game servers play; every save is logged and can be taken back to an older version; moderators can look |
| Add maps (`/admin/servers/map-adds`): upload a map or take one from the Steam Workshop, the pools and servers that get it, stop an add that is not finished | (new) | **admin** | decides what game servers play; files are checked, a different file under a name in use is refused, and every add is logged; moderators can look |
| Map of the week (`/admin/servers/map-week`): the map of a week, the list the other weeks go through, and the switch that puts it in the map pools | (new) | **admin** | shows on the home page and, switched on, decides what game servers play; a server without the file never gets it; every change is logged; moderators can look |
| Map pools (`/admin/servers/map-pools`): maps and missions per pool, servers that play it | (new) | **admin** | decides what game servers play; every save is logged and can be taken back to an older version, the last change of its servers with an undo; moderators can look |
| Weapon balance (`/admin/servers/balance`): the attributes of every weapon in the x1000, x1000 base, x1000 MvM, x10 and Freak Fortress lists | (new) | **admin** | decides how game servers play; each value has a lowest and highest number; a save goes to a staff vote (see Workshop votes) and reaches the servers at their next map change once it is accepted; it is logged, and an admin can take the list back to any older version without a vote; moderators can look, also at how MvM runs went on each version (`MvM runs`) |
| One game server (`/admin/servers/<id>`): its template and what it runs on a map; its exceptions (`/admin/servers/<id>/exceptions`), the plugins and settings only it has; its files (`/admin/servers/<id>/files`), read only: names, sizes and times, never contents | (new) | **admin** | decides how a game server plays; every save is logged and can be taken back to an older version; secrets and console commands are refused; moderators can look |
| Plugins (`/admin/servers/plugins`): each server's plugins as it last reported them, and which page has one off | (new) | mod | read only: plugins go on or off in a template, for all servers or in a server's exceptions |
| Plugin uploads (`/admin/servers/plugins/uploads`): upload a plugin with its files, pick servers, templates or game modes, go back to an older version, remove it | (new) | **admin** | puts code on game servers; the server checks every file type, size and path, and refuses Titan's own plugins and files with keys; staff limited to some servers upload only for those; every change is logged and can be taken back; it loads at the next map change; moderators can look |
| Reload plugins (`/admin/servers/plugins/reload`, and in a plugin's details on a server): reload a plugin, the phrases or a config on running servers | (new) | **admin** | stops a plugin while people play; it sends fixed console commands only, to servers that are online; a server with players in an MvM run gets a plugin only after a second confirmation; staff limited to some servers reach only those; every reload is logged with its servers |
| Map themes (`/admin/servers/themes`): the sky, light, colours, fog and weather of each server's map, chosen for this map now, this map always, every map or every server, and the presets staff mix themselves | (new) | **admin** | changes how a map looks, the same choice as `!themes` in game; it is logged with who made it and the server keeps it; staff limited to some servers choose only for those, and cannot make, change or delete a preset or choose for every server; a preset made on the website or in game reaches every server; moderators can look |
| Game server machines (`/admin/servers/hosts`): power state, resource use, console, power, files and backups of a server, through its panel | (new) | **admin** (restore or delete a backup: **root**) | reaches the machine a game server runs on; moderators can see status only; every change is logged; stop and restart are refused while players are on unless forced with a reason; files with keys or passwords are never shown; nothing is connected, and a connected server stays read only, until the Titan server is set up for it |
| Test servers (on `/admin/servers/hosts`): make a TF2 server to try a plugin on, set it up again, reset it, put it to sleep, delete it | (new) | **admin** | costs money while it is on; it stops by itself when it is empty; players cannot join it and it has no Game API token, so nothing on it reaches real accounts; Titan only touches servers its test key made, with closed ports and "test" in the name; staff limited to some servers cannot use it; every change is logged; nothing can be made until the Titan server has the test key |
| Live console (`/admin/servers/<server>/console`): a server's console lines, commands, and its Discord webhook | (new) | **admin** (what moderators may do: set by **root**) | moderators have no access until an owner lets them read, or read and send the common jobs (say, kick one player, change map, reload a plugin, run a config); commands that stop a server or touch a secret are refused for everyone; every command is logged with its sender |
| Chat commands (`/admin/servers/commands`): add, edit, delete, paste many | master | **admin** | same reasoning as the maps library; moderators can look |
| Player events (`/admin/events`): approve, reject, restore | mod | mod | a staff rejection needs a reason (sent to the host) and is now in the audit log |
| Updates (`/admin/updates`): write, edit, hide and delete what is new on the site, in game, in the launcher and on Discord | mod | mod | one form (#1962); imported posts can be hidden, not deleted; every change is logged |
| Blog (`/admin/blog`): publish, unpublish, pin blog posts | admin | admin | moderators can look; there is no delete, unpublish takes a post down |
| Writer posts (`/admin/writers`): publish or turn down blog posts from community writers, add and remove writers | (new) | **admin** | puts text on the public blog, like the Blog page; a post goes up only as staff read it; turning one down needs a reason, sent to the writer; every step is logged; moderators can read what waits. The writer role is a record of its own, not a site role, and opens no staff page |
| Art contests (`/admin/contests`): set up, change and delete a contest, take out an entry, confirm the winner | (new) | mod; confirming the winner: **admin** | taking out an entry needs a reason, sent to the player; confirming puts the art on the home page or in the shop, so it asks for the sign-in check again; nobody confirms their own entry; every step is logged |
| Titan+ members (`/admin/subscribers`): who has Titan Plus, since when, until when | – | admin | no payment amounts in the list; ending Titan+ early needs a reason |
| Give, extend or end a player's Titan+ (`/admin/users/:id`) | – | admin | free of charge: 7 or 30 days, until a date, or for life; needs a reason, goes in the staff log, and the player is told |
| Try a casino table before players get it: `/arcade/roulette`, `/arcade/blackjack` and `/arcade/poker` while their switch on `/admin/flags` is off | (new) | **admin** | they play with their own Lucky Coins, and age, stakes and limits are the ones of players; there is no menu entry or Arcade card, and everybody else gets a 404. Switching poker off gives all coins back at a table with a player on it; a table with only admins stays open (`requireFlagOrStaff`, #848) |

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
moderators keep every moderation tool (bans, reports, tickets, forum
moderation) and the in-game admin menu.
