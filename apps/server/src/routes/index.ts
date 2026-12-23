// Pre-wired API router. Every work package owns `./<pkg>.ts` mounted at
// `/api/<pkg>`. Do not reorder; packages only edit their own file.
import { Hono } from "hono";

import { jobsRoutes } from "../jobs";
import { adultGate, arcadeGate } from "../lib/age-gate";
import { featureGate } from "../lib/feature-gate";
import type { AppEnv } from "../lib/http";
import { adminRoutes } from "./admin";
import { adventRoutes } from "./advent";
import { birthdayGiftRoutes } from "./birthday-gifts";
import { bountyHeadRoutes } from "./bounty-heads";
import { casinoRoutes } from "./casino";
import { lotteryParticipantsRoutes } from "./casino-participants";
import { challengesRoutes } from "./challenges";
import { chatRoutes } from "./chat";
import { chemistryRoutes } from "./chemistry";
import { climbRoutes } from "./climb";
import { coinflipRoutes } from "./coinflip";
import { commerceRoutes } from "./commerce";
import { contentRoutes } from "./content";
import { coreRoutes } from "./core";
import { discordRoutes } from "./discord";
import { eventsRoutes } from "./events";
import { factionsRoutes } from "./factions";
import { farmRoutes } from "./farm";
import { flairRoutes } from "./flair";
import { fortuneRoutes } from "./fortune";
import { forumRoutes } from "./forum";
import { galleryRoutes } from "./gallery";
import { gallerySubmissionRoutes } from "./gallery-submissions";
import { gameV1Routes } from "./game";
import { githubRoutes } from "./github";
import { guildsRoutes } from "./guilds";
import { inventoryRoutes } from "./inventory";
import { itemsRoutes } from "./items";
import { legendsRoutes } from "./legends";
import { liveRoutes } from "./live";
import { mapsRoutes } from "./maps";
import { marketRoutes } from "./market";
import { marketBrowseRoutes } from "./market/browse";
import { marketExchangeRoutes } from "./market/exchange";
import { tradePostRoutes } from "./market/posts";
import { meRoutes } from "./me";
import { medalsRoutes } from "./medals";
import { mediaUploadRoutes } from "./media-uploads";
import { pageBackgroundRoutes } from "./page-background";
import { partnerRoutes } from "./partner";
import { playRoutes } from "./play";
import { playerContractsRoutes } from "./player-contracts";
import { progressionRoutes } from "./progression";
import { secretSantaRoutes } from "./secret-santa";
import { seoRoutes } from "./seo";
import { serversRoutes } from "./servers";
import { socialRoutes } from "./social";
import { statsRoutes } from "./stats";
import { steamChatRoutes } from "./steam-chat";
import { supportRoutes } from "./support";
import { tf2CreationsRoutes } from "./tf2-creations";
import { tf2DataRoutes } from "./tf2-data";
import { tf2HudRoutes } from "./tf2-hud";
import { tf2SteamRoutes } from "./tf2-steam";
import { tf2TradingRoutes } from "./tf2-trading";
import { titlesRoutes } from "./titles";
import { tradebotRoutes } from "./tradebot";
import { updatesRoutes } from "./updates";
import { versionRoutes } from "./version";
import { wardrobeRoutes } from "./wardrobe";
import { workshopRoutes } from "./workshop";
import { wornLookRoutes } from "./worn-look";

export const apiRoutes = new Hono<AppEnv>()
	.route("/core", coreRoutes)
	.route("/jobs", jobsRoutes)
	.route("/admin", adminRoutes)
	// Casino, crates and arcade: the stored 18+ answer for every play, open and
	// buy (lib/age-gate.ts). Real-money card checkouts need the 18+ answer too.
	.use("/inventory/chests", arcadeGate)
	.use("/inventory/chests/*", arcadeGate)
	.route("/inventory", inventoryRoutes)
	.use("/commerce/checkout", adultGate)
	.use("/commerce/exchange/tf2", adultGate)
	.route("/commerce", commerceRoutes)
	.route("/market/posts", tradePostRoutes)
	.route("/market", marketRoutes)
	.route("/market", marketExchangeRoutes)
	.route("/market", marketBrowseRoutes)
	.use("/coinflip/*", arcadeGate)
	.route("/coinflip", coinflipRoutes)
	.use("/casino/*", arcadeGate)
	.route("/casino", casinoRoutes)
	.route("/casino", lotteryParticipantsRoutes)
	.route("/social", socialRoutes)
	.route("/forum", forumRoutes)
	.route("/chat", chatRoutes)
	.route("/live", liveRoutes)
	.route("/challenges", challengesRoutes)
	.route("/progression", progressionRoutes)
	.route("/events", eventsRoutes)
	.route("/workshop", workshopRoutes)
	.route("/servers", serversRoutes)
	.route("/maps", mapsRoutes)
	.route("/support", supportRoutes)
	.route("/stats", statsRoutes)
	.route("/tradebot/chat", steamChatRoutes)
	.route("/tradebot", tradebotRoutes)
	.route("/content", contentRoutes)
	.route("/flair", flairRoutes)
	.route("/medals", medalsRoutes)
	.route("/game/v1", gameV1Routes)
	.route("/play", playRoutes)
	.route("/player-contracts", playerContractsRoutes)
	.route("/chemistry", chemistryRoutes)
	.use("/climb/*", arcadeGate)
	.route("/climb", climbRoutes)
	.route("/discord", discordRoutes)
	.route("/github", githubRoutes)
	.route("/partner/v1", partnerRoutes)
	// Off until the security review of factions (FACTIONS_API_ENABLED, fails closed).
	.use("/factions/*", featureGate("FACTIONS_API_ENABLED"))
	.route("/factions", factionsRoutes)
	.use("/farm/*", arcadeGate)
	.route("/farm", farmRoutes)
	.use("/fortune/*", arcadeGate)
	.route("/fortune", fortuneRoutes)
	.route("/guilds", guildsRoutes)
	// Item history and the drops feed. Private profiles and inventories are
	// masked (rest.md M-1).
	.route("/items", itemsRoutes)
	// Defeat the 7 Legends. /legends/admin/* is root only.
	.route("/legends", legendsRoutes)
	.route("/advent", adventRoutes)
	.route("/secret-santa", secretSantaRoutes)
	.route("/tf2/creations", tf2CreationsRoutes)
	// The item data read out of the game, sent by a GitHub job (#1404).
	.route("/tf2-data", tf2DataRoutes)
	// The Outpost.
	.route("/tf2/trading", tf2TradingRoutes)
	// Finding TF2 players and what they have equipped, read from Steam.
	.route("/tf2/steam", tf2SteamRoutes)
	.route("/birthday-gifts", birthdayGiftRoutes)
	.route("/bounty-heads", bountyHeadRoutes)
	.route("/titles", titlesRoutes)
	.route("/updates", updatesRoutes)
	// Sitemap listings of the public pages (titan.tf/sitemap.xml reads these).
	.route("/seo", seoRoutes)
	// The build the site runs (commit, build number), for deploy checks.
	.route("/version", versionRoutes)
	.route("/wardrobe", wardrobeRoutes)
	.route("/worn-look", wornLookRoutes)
	.route("/hud", tf2HudRoutes)
	.route("/page-background", pageBackgroundRoutes)
	// Picture uploads to the media bucket (#653).
	.route("/media/uploads", mediaUploadRoutes)
	// The signed-in account's own settings (the sidebar layouts).
	.route("/me", meRoutes)
	// Players' screenshots for the wall and their staff queue (#572).
	.route("/gallery/submissions", gallerySubmissionRoutes)
	// The picture walls (titan.tf/weare, /history): public reads.
	.route("/gallery", galleryRoutes);

export type ApiRoutes = typeof apiRoutes;
