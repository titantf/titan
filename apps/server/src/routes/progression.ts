// Work package: progression
//
// Quests, contracts/jobs, dailies, campaigns, battle pass, seasons.
// Mounted at /api/progression by ./index.ts (pre-wired).
//
//   GET  /quests                       active (signed in) / disabled / gallery / reported
//   GET  /quests/:id/reports           staff: player reports of a quest (paginated)
//   GET  /contracts                    currently offered contracts
//   GET  /contracts/mine               signed in: my accepted contract runs + tasks
//   /hub/*                             contracts hub: read, claim, drop, quest pin and report
//   GET  /team-contracts               team contracts running on the game servers
//   GET  /dailies                      signed in: daily tasks, streak, weekly flags
//   POST /dailies/:task/claim          signed in: claim a daily reward
//   GET  /battlepass                   enabled campaigns
//   GET  /battlepass/:slug             campaign track (+ my level/swords)
//   GET  /seasons                      seasons (current + past)
//   GET  /seasons/me                   signed in: my season XP, level and rank
//   GET  /seasons/players/:steamId     a player's season level, past standings, badges
//   GET  /seasons/:number/leaderboard  top 100 (global or ?country=XX), live or frozen
//   GET  /seasons/:number/countries    countries with players in the season
//   /tracking/*                        the side panel tracked list (#748)
//   /admin/*                           admin tooling (quests, campaigns, contracts)
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import { progressionAdminRoutes } from "./progression/admin";
import { battlepassRoutes } from "./progression/battlepass";
import { contractsRoutes } from "./progression/contracts";
import { dailiesRoutes } from "./progression/dailies";
import { hubRoutes } from "./progression/hub";
import { questsRoutes } from "./progression/quests";
import { seasonsRoutes } from "./progression/seasons";
import { teamContractsRoutes } from "./progression/team-contracts";
import { trackingRoutes } from "./progression/tracking";

export const progressionRoutes = new Hono<AppEnv>()
	.route("/quests", questsRoutes)
	.route("/contracts", contractsRoutes)
	.route("/hub", hubRoutes)
	.route("/tracking", trackingRoutes)
	.route("/team-contracts", teamContractsRoutes)
	.route("/dailies", dailiesRoutes)
	.route("/battlepass", battlepassRoutes)
	.route("/seasons", seasonsRoutes)
	.route("/admin", progressionAdminRoutes);
