// Pre-wired API router. Every work package owns `./<pkg>.ts` mounted at
// `/api/<pkg>`. Do not reorder; packages only edit their own file.
import { Hono } from "hono";

import { jobsRoutes } from "../jobs";
import { featureGate } from "../lib/feature-gate";
import type { AppEnv } from "../lib/http";
import { adminRoutes } from "./admin";
import { adventRoutes } from "./advent";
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
import { gameV1Routes } from "./game";
import { guildsRoutes } from "./guilds";
import { inventoryRoutes } from "./inventory";
import { itemsRoutes } from "./items";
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
import { wardrobeRoutes } from "./wardrobe";
import { workshopRoutes } from "./workshop";

export const apiRoutes = new Hono<AppEnv>()
	.route("/core", coreRoutes)
	.route("/jobs", jobsRoutes)
	.route("/admin", adminRoutes)
	.route("/inventory", inventoryRoutes)
	.route("/commerce", commerceRoutes)
	.route("/market/posts", tradePostRoutes)
	.route("/market", marketRoutes)
	.route("/market", marketExchangeRoutes)
	.route("/market", marketBrowseRoutes)
	.route("/coinflip", coinflipRoutes)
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
	.route("/climb", climbRoutes)
	.route("/discord", discordRoutes)
	// Off until the security review of factions (FACTIONS_API_ENABLED, fails closed).
	.use("/factions/*", featureGate("FACTIONS_API_ENABLED"))
	.route("/factions", factionsRoutes)
	.route("/farm", farmRoutes)
	// Behind the `fortune` flag (off by default): every route 404s while off.
	.route("/fortune", fortuneRoutes)
	// Off until guilds.md items 2-4 are fixed (GUILDS_API_ENABLED, fails closed).
	.use("/guilds/*", featureGate("GUILDS_API_ENABLED"))
	.route("/guilds", guildsRoutes)
	// Item history, off unless ITEMS_HISTORY_ENABLED is true (fails closed).
	// The drops feed and its summary answer either way (OPEN_UNDER_GATE in
	// lib/feature-gate.ts). Private profiles and inventories are masked (rest.md M-1).
	.use("/items/*", featureGate("ITEMS_HISTORY_ENABLED"))
	.route("/items", itemsRoutes)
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
	.route("/titles", titlesRoutes)
	.route("/wardrobe", wardrobeRoutes)
	.route("/hud", tf2HudRoutes)
	.route("/page-background", pageBackgroundRoutes);

export type ApiRoutes = typeof apiRoutes;
