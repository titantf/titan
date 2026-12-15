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
import { casinoRoutes } from "./casino";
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
import { pageBackgroundRoutes } from "./page-background";
import { playerContractsRoutes } from "./player-contracts";
import { progressionRoutes } from "./progression";
import { secretSantaRoutes } from "./secret-santa";
import { serversRoutes } from "./servers";
import { socialRoutes } from "./social";
import { statsRoutes } from "./stats";
import { supportRoutes } from "./support";
import { tf2CreationsRoutes } from "./tf2-creations";
import { tf2HudRoutes } from "./tf2-hud";
import { tf2SteamRoutes } from "./tf2-steam";
import { tf2TradingRoutes, tf2TradingStatusRoutes } from "./tf2-trading";
import { titlesRoutes } from "./titles";
import { tradebotRoutes } from "./tradebot";
import { updatesRoutes } from "./updates";
import { versionRoutes } from "./version";
import { wardrobeRoutes } from "./wardrobe";
import { workshopRoutes } from "./workshop";

export const apiRoutes = new Hono<AppEnv>()
	.route("/core", coreRoutes)
	.route("/jobs", jobsRoutes)
	.route("/admin", adminRoutes)
	// Casino, crates and arcade: the `arcade` kill switch (404 for every method
	// while off) and the stored 18+ answer for every play, open and buy
	// (lib/age-gate.ts). Real-money card checkouts need the 18+ answer too.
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
	.route("/tradebot", tradebotRoutes)
	.route("/content", contentRoutes)
	.route("/flair", flairRoutes)
	.route("/game/v1", gameV1Routes)
	.route("/player-contracts", playerContractsRoutes)
	.route("/chemistry", chemistryRoutes)
	.use("/climb/*", arcadeGate)
	.route("/climb", climbRoutes)
	.route("/discord", discordRoutes)
	// Off until the security review of factions (FACTIONS_API_ENABLED, fails closed).
	.use("/factions/*", featureGate("FACTIONS_API_ENABLED"))
	.route("/factions", factionsRoutes)
	.use("/farm/*", arcadeGate)
	.route("/farm", farmRoutes)
	// Behind the `fortune` flag (off by default): every route 404s while off.
	.use("/fortune/*", arcadeGate)
	.route("/fortune", fortuneRoutes)
	// Off until guilds.md items 2-4 are fixed (GUILDS_API_ENABLED, fails closed).
	.use("/guilds/*", featureGate("GUILDS_API_ENABLED"))
	.route("/guilds", guildsRoutes)
	// Item history, off unless ITEMS_HISTORY_ENABLED is true (fails closed).
	// The drops feed and its summary answer either way (OPEN_UNDER_GATE in
	// lib/feature-gate.ts). Private profiles and inventories are masked (rest.md M-1).
	.use("/items/*", featureGate("ITEMS_HISTORY_ENABLED"))
	.route("/items", itemsRoutes)
	// Defeat the 7 Legends. Public routes behind the `legendsHunt` flag (off by
	// default, 404 while off); /legends/admin/* is root only and answers either way.
	.route("/legends", legendsRoutes)
	.route("/advent", adventRoutes)
	.route("/secret-santa", secretSantaRoutes)
	.route("/tf2/creations", tf2CreationsRoutes)
	// The Outpost, off until the owner decides on the metal-to-gems exchange
	// (TF2_TRADING_API_ENABLED, fails closed). The status read stays open.
	.route("/tf2/trading-status", tf2TradingStatusRoutes)
	.use("/tf2/trading/*", featureGate("TF2_TRADING_API_ENABLED"))
	.route("/tf2/trading", tf2TradingRoutes)
	// Finding TF2 players and what they have equipped, read from Steam; off
	// until Security's review of the Steam reads (TF2_STEAM_API_ENABLED).
	.use("/tf2/steam/*", featureGate("TF2_STEAM_API_ENABLED"))
	.route("/tf2/steam", tf2SteamRoutes)
	.route("/birthday-gifts", birthdayGiftRoutes)
	.route("/titles", titlesRoutes)
	.route("/updates", updatesRoutes)
	// The build the site runs (commit, build number), for deploy checks.
	.route("/version", versionRoutes)
	.route("/wardrobe", wardrobeRoutes)
	.route("/hud", tf2HudRoutes)
	.route("/page-background", pageBackgroundRoutes)
	// Screenshot submissions to the weare wall: before the walls' /:set.
	.route("/gallery/submissions", gallerySubmissionRoutes)
	// The picture walls (titan.tf/weare, /history): public reads.
	.route("/gallery", galleryRoutes);

export type ApiRoutes = typeof apiRoutes;
