// Pre-wired API router. Every work package owns `./<pkg>.ts` mounted at
// `/api/<pkg>`. Do not reorder; packages only edit their own file.
import { Hono } from "hono";

import { jobsRoutes } from "../jobs";
import { adultGate, arcadeGate } from "../lib/age-gate";
import { featureGate } from "../lib/feature-gate";
import type { AppEnv } from "../lib/http";
import { adminRoutes } from "./admin";
import { adventRoutes } from "./advent";
import { balanceRoutes } from "./balance";
import { birthdayGiftRoutes } from "./birthday-gifts";
import { blueprintRoutes } from "./blueprints";
import { bountyHeadRoutes } from "./bounty-heads";
import { bulkJobRoutes } from "./bulk-jobs";
import { casinoRoutes } from "./casino";
import { casinoBingoRoutes } from "./casino-bingo";
import { casinoBlackjackRoutes } from "./casino-blackjack";
import { casinoCrashRoutes } from "./casino-crash";
import { lotteryParticipantsRoutes } from "./casino-participants";
import { casinoPokerRoutes } from "./casino-poker";
import { casinoRhythmRoutes } from "./casino-rhythm";
import { casinoRouletteRoutes } from "./casino-roulette";
import {
	casinoMinesRoutes,
	casinoPlinkoRoutes,
	casinoSlideRoutes,
} from "./casino-solo";
import { challengeCardsRoutes } from "./challenge-cards";
import { challengesRoutes } from "./challenges";
import { chatRoutes } from "./chat";
import { chemistryRoutes } from "./chemistry";
import { climbRoutes } from "./climb";
import { coinflipRoutes } from "./coinflip";
import { commerceRoutes } from "./commerce";
import { contentRoutes } from "./content";
import { contestRoutes } from "./contests";
import { coreRoutes } from "./core";
import { dailyGamesRoutes } from "./daily-games";
import { discordRoutes } from "./discord";
import { eventsRoutes } from "./events";
import { factionsRoutes } from "./factions";
import { farmRoutes } from "./farm";
import { farmDefenceRoutes } from "./farm-defence";
import { farmGuildLandRoutes } from "./farm-guild-land";
import { farmRaidRoutes } from "./farm-raids";
import { farmWorldRoutes } from "./farm-world";
import { fishingRoutes } from "./fishing";
import { flairRoutes } from "./flair";
import { fortuneRoutes } from "./fortune";
import { forumRoutes } from "./forum";
import { galleryRoutes } from "./gallery";
import { gallerySubmissionRoutes } from "./gallery-submissions";
import { gameV1Routes } from "./game";
import { githubRoutes } from "./github";
import { guildsRoutes } from "./guilds";
import { hireRoutes } from "./hire";
import { huntRoutes } from "./hunt";
import { inventoryRoutes } from "./inventory";
import { itemsRoutes } from "./items";
import { legendsRoutes } from "./legends";
import { liveRoutes } from "./live";
import { mapsRoutes } from "./maps";
import { marketRoutes } from "./market";
import { marketAuctionRoutes } from "./market/auctions";
import { marketBrowseRoutes } from "./market/browse";
import { marketExchangeRoutes } from "./market/exchange";
import { liveTradeRoutes } from "./market/live-trades";
import { tradePostRoutes } from "./market/posts";
import { meRoutes } from "./me";
import { medalsRoutes } from "./medals";
import { mediaUploadRoutes } from "./media-uploads";
import { mileageRoutes } from "./mileage";
import { mineRoutes } from "./mine";
import { oauthAppsRoutes } from "./oauth-apps";
import { pageBackgroundRoutes } from "./page-background";
import { partnerRoutes } from "./partner";
import { petsRoutes } from "./pets";
import { petsBreedingRoutes } from "./pets-breeding";
import { petsExpeditionsRoutes } from "./pets-expeditions";
import { petsStadiumsRoutes } from "./pets-stadiums";
import { playRoutes } from "./play";
import { playerContractsRoutes } from "./player-contracts";
import { progressionRoutes } from "./progression";
import { publicApiV1Routes } from "./public-api";
import { secretSantaRoutes } from "./secret-santa";
import { seoRoutes } from "./seo";
import { serversRoutes } from "./servers";
import { sleighRoutes } from "./sleigh";
import { socialRoutes } from "./social";
import { sponsoredQuestRoutes } from "./sponsored-quests";
import { statsRoutes } from "./stats";
import { steamChatRoutes } from "./steam-chat";
import { supportRoutes } from "./support";
import { tf2CreationsRoutes } from "./tf2-creations";
import { tf2DataRoutes } from "./tf2-data";
import { tf2HudRoutes } from "./tf2-hud";
import { tf2SteamRoutes } from "./tf2-steam";
import { tf2TradingRoutes } from "./tf2-trading";
import { titlesRoutes } from "./titles";
import { tournamentRoutes } from "./tournaments";
import { tradebotRoutes } from "./tradebot";
import { tugOfWarRoutes } from "./tug-of-war";
import { updatesRoutes } from "./updates";
import { versionRoutes } from "./version";
import { wardrobeRoutes } from "./wardrobe";
import { weaponRoutes } from "./weapons";
import { winRunRoutes } from "./win-run";
import { workshopRoutes } from "./workshop";
import { wornLookRoutes } from "./worn-look";

export const apiRoutes = new Hono<AppEnv>()
	.route("/core", coreRoutes)
	.route("/jobs", jobsRoutes)
	.route("/admin", adminRoutes)
	// Games of chance and chests: the stored 18+ answer for every play, open and
	// buy (lib/age-gate.ts). Real-money card checkouts need the 18+ answer too.
	// Titan Farm, The Climb, the Australium Mine, The Old Pond and Smissmas Sleigh Run are
	// open to every player (#1753).
	.use("/inventory/chests", arcadeGate)
	.use("/inventory/chests/*", arcadeGate)
	.route("/inventory", inventoryRoutes)
	.use("/commerce/checkout", adultGate)
	.use("/commerce/exchange/tf2", adultGate)
	.route("/commerce", commerceRoutes)
	.route("/market/posts", tradePostRoutes)
	.route("/market/auctions", marketAuctionRoutes)
	.route("/market/live-trades", liveTradeRoutes)
	.route("/market", marketRoutes)
	.route("/market", marketExchangeRoutes)
	.route("/market", marketBrowseRoutes)
	.use("/coinflip/*", arcadeGate)
	.route("/coinflip", coinflipRoutes)
	.use("/casino/*", arcadeGate)
	.route("/casino/bingo", casinoBingoRoutes)
	.route("/casino/rhythm", casinoRhythmRoutes)
	.route("/casino/roulette", casinoRouletteRoutes)
	.route("/casino/blackjack", casinoBlackjackRoutes)
	.route("/casino/poker", casinoPokerRoutes)
	.route("/casino/crash", casinoCrashRoutes)
	.route("/casino/mines", casinoMinesRoutes)
	.route("/casino/plinko", casinoPlinkoRoutes)
	.route("/casino/slide", casinoSlideRoutes)
	.route("/casino", casinoRoutes)
	.route("/casino", lotteryParticipantsRoutes)
	.route("/social", socialRoutes)
	.route("/forum", forumRoutes)
	.route("/chat", chatRoutes)
	.route("/live", liveRoutes)
	.route("/challenge-cards", challengeCardsRoutes)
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
	.route("/contests", contestRoutes)
	.route("/flair", flairRoutes)
	.route("/medals", medalsRoutes)
	.route("/mileage", mileageRoutes)
	.route("/game/v1", gameV1Routes)
	.route("/play", playRoutes)
	.route("/player-contracts", playerContractsRoutes)
	// Daily contracts a sponsor pays for (#174).
	.route("/sponsored-quests", sponsoredQuestRoutes)
	.route("/blueprints", blueprintRoutes)
	.route("/chemistry", chemistryRoutes)
	.route("/climb", climbRoutes)
	// Smissmas Sleigh Run, open in December only (#2046).
	.route("/sleigh", sleighRoutes)
	.route("/discord", discordRoutes)
	.route("/github", githubRoutes)
	.route("/partner/v1", partnerRoutes)
	// Hatching is a random opening, as chests are, and so is breeding; the rest is not.
	.use("/pets/hatch/*", arcadeGate)
	.use("/pets/breeding/*", arcadeGate)
	.route("/pets", petsBreedingRoutes)
	.route("/pets", petsExpeditionsRoutes)
	.route("/pets", petsStadiumsRoutes)
	.route("/pets", petsRoutes)
	.route("/weapons", weaponRoutes)
	// Login with Titan and the public API for registered apps (#539).
	.route("/oauth-apps", oauthAppsRoutes)
	.route("/v1", publicApiV1Routes)
	// Off until the security review of factions (FACTIONS_API_ENABLED, fails closed).
	.use("/factions/*", featureGate("FACTIONS_API_ENABLED"))
	.route("/factions", factionsRoutes)
	.route("/farm", farmRoutes)
	.route("/farm/defence", farmDefenceRoutes)
	.route("/farm/guild-land", farmGuildLandRoutes)
	.route("/farm/raids", farmRaidRoutes)
	.route("/farm/world", farmWorldRoutes)
	.route("/mine", mineRoutes)
	.route("/fishing", fishingRoutes)
	.use("/arcade/daily/*", arcadeGate)
	.route("/arcade/daily", dailyGamesRoutes)
	.use("/fortune/*", arcadeGate)
	.route("/fortune", fortuneRoutes)
	.route("/guilds", guildsRoutes)
	.route("/hire", hireRoutes)
	.route("/hunt", huntRoutes)
	// Item history and the drops feed. Private profiles and inventories are
	// masked (rest.md M-1).
	.route("/items", itemsRoutes)
	// Defeat the 7 Legends. /legends/admin/* is root only.
	.route("/legends", legendsRoutes)
	.route("/advent", adventRoutes)
	.route("/secret-santa", secretSantaRoutes)
	.route("/tug-of-war", tugOfWarRoutes)
	.route("/tf2/creations", tf2CreationsRoutes)
	// The item data read out of the game, sent by a GitHub job (#1404).
	.route("/tf2-data", tf2DataRoutes)
	// The Outpost.
	.route("/tf2/trading", tf2TradingRoutes)
	// Finding TF2 players and what they have equipped, read from Steam.
	.route("/tf2/steam", tf2SteamRoutes)
	.route("/birthday-gifts", birthdayGiftRoutes)
	// Weapon changes players suggest and vote on (#1706).
	.route("/balance", balanceRoutes)
	.route("/bounty-heads", bountyHeadRoutes)
	.route("/bulk-jobs", bulkJobRoutes)
	.route("/titles", titlesRoutes)
	.route("/tournaments", tournamentRoutes)
	.route("/updates", updatesRoutes)
	// Sitemap listings of the public pages (titan.tf/sitemap.xml reads these).
	.route("/seo", seoRoutes)
	// The build the site runs (commit, build number), for deploy checks.
	.route("/version", versionRoutes)
	.route("/wardrobe", wardrobeRoutes)
	.route("/win-run", winRunRoutes)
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
