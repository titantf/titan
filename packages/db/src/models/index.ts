// Pre-wired barrel. Each work package owns one file (or one folder) below.
// Do not reorder; only the owning package edits its own file.

export * from "./account-deletions";
export * from "./admin";
// Admin XP ledger (#1164).
export * from "./admin-xp";
export * from "./advent";
export * from "./auth.model";
export * from "./ban-reviews";
export * from "./birthday-gifts";
export * from "./casino";
export * from "./challenges";
export * from "./chat";
export * from "./chat-player-line";
export * from "./chemistry";
export * from "./climb";
export * from "./coinflip";
export * from "./commerce";
export * from "./commerce-banned-charges";
export * from "./commerce-payout";
export * from "./commerce-renewal-stops";
export * from "./commerce-sales";
export * from "./content";
export * from "./core";
export * from "./email";
export * from "./events";
export * from "./factions";
export * from "./farm";
export * from "./flair";
export * from "./fortune";
export * from "./forum";
export * from "./forum-insights";
// Picture walls (titan.tf/weare, /history).
export * from "./gallery";
export * from "./gallery-submissions";
// Game API v1 (docs/game/ARCHITECTURE.md): foundation + per-domain models.
export * from "./game";
export * from "./game-casino";
export * from "./game-challenges-contracts";
export * from "./game-contract-ranks";
export * from "./game-economy";
export * from "./game-mvm-challenges";
export * from "./game-players-chat";
export * from "./game-presentation-gamemodes";
export * from "./game-quests-law";
export * from "./game-server-admin";
export * from "./game-store";
// Contributor sync: cached GitHub API answers.
export * from "./github";
export * from "./guilds";
// The contracts hub filters a player last used (/api/progression/hub/view).
export * from "./hub-view";
export * from "./inventory";
export * from "./ip-bans";
export * from "./item-changes";
export * from "./item-history";
export * from "./items";
// Scheduler: delayed job queue (apps/server/src/jobs/queue).
export * from "./jobs";
// The content packs a launcher reported (#1442), one row per player.
export * from "./launcher-packs";
// Legend badges (#870), granted when a legend falls.
export * from "./legend-badges";
export * from "./legends";
// The Legends contribution ledger (#870), written by the legends fold.
export * from "./legends-ledger";
// Legend loot grants (#863).
export * from "./legends-loot";
export * from "./maps";
export * from "./maps-stats";
export * from "./market";
export * from "./market-exchange";
// Medals as items (#769): one grant per player and medal.
export * from "./medal-grants";
// Picture uploads to the media bucket (/api/media/uploads).
export * from "./media-uploads";
// Titan 3 numbers (user.titan3Number): the counter document.
export * from "./member-numbers";
export * from "./nav-layout";
export * from "./news";
// Partner servers that pay titan XP (#1146).
export * from "./partner-servers";
export * from "./platform";
export * from "./player-contracts";
// What each player tracks on the in-game side panel, in order (#748).
export * from "./player-tracking";
// Who saw a player's posts and profile, and the daily totals (#924).
export * from "./profile-insights";
export * from "./progression";
// Quests, quest drops and quest reports.
export * from "./quests";
export * from "./rebirths";
export * from "./revisions";
export * from "./reward-tickets";
// Role levels staff set by hand (#1431).
export * from "./role-levels";
// The big official events of the year on /events/seasonal (#144).
export * from "./seasonal-events";
export * from "./seasons";
export * from "./secret-santa";
// When a player last looked at each part of the site (#1559).
export * from "./section-seen";
// Real game-server cost per month and daily exchange rates (#954).
export * from "./server-costs";
export * from "./server-live";
export * from "./servers";
// Maps staff add from the portal (#1489).
export * from "./servers/map-adds";
// What each server said about its MvM missions (#1488).
export * from "./servers/mission-loads";
export * from "./servers/server-plugins";
// Server templates: pool, plugin pack and settings for many servers (#690).
export * from "./servers/server-templates";
export * from "./servers-heartbeat";
export * from "./servers-registry";
export * from "./social";
export * from "./social-blocks";
export * from "./social-feed-rankings";
export * from "./social-follows";
export * from "./social-insights";
export * from "./social-news";
export * from "./social-pending-replies";
export * from "./social-post-visibility";
// The labelled sponsor line in the game chat and on the chat page (#99).
export * from "./sponsor-lines";
// Sponsored game servers by GameServer id (#672).
export * from "./sponsored-servers";
export * from "./staff-email";
export * from "./stats/classic-mvm";
export * from "./stats/legacy-table-map";
export * from "./stats/mvm-codes";
export * from "./stats/mvm-datasets";
export * from "./stats/novus-mvm";
export * from "./stats/novus-star-times";
export * from "./stats/server-stat-hours";
export * from "./stats/statistics-snapshot";
export * from "./stats/summer-challenge";
// Regional leaderboards: indexes on Profile (core.ts is at its line budget).
export * from "./stats-boards";
// Strikes on players and staff (#221).
export * from "./strikes";
export * from "./supply";
// Supply Store daily rotation: settings, drop pool, plans, day records.
export * from "./supply-drop";
export * from "./support";
export * from "./support-help";
export * from "./support-submissions";
export * from "./tf2-creations";
// The item data read out of the game (/api/tf2-data).
export * from "./tf2-data";
export * from "./tf2-item-prices";
export * from "./tf2-trading";
export * from "./title-grants";
export * from "./titles";
export * from "./trade-posts";
export * from "./tradebot";
export * from "./two-step";
export * from "./unreleased";
export * from "./updates";
export * from "./votes";
export * from "./wardrobe";
export * from "./workshop";
export * from "./workshop-missions";
export * from "./workshop-placements";
export * from "./workshop-publishes";
export * from "./workshop-social";
export * from "./workshop-uploads";
