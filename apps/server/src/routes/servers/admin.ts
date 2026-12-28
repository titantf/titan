// Staff tooling for the servers package (/api/servers/admin/*):
// RCON queue (./admin/rcon) and what its box suggests
// (./admin/rcon-suggestions); the live console (./admin/console) and one message
// to all servers (./admin/console-messages); in-game news, plugin version, commands, newest
// maps, map requests (./admin/content); server registry + plugin tokens,
// integration config (./admin/registry); the machines the servers run on:
// status, console, power, files, backups (./admin/hosts, ./admin/hosts-files),
// and the test servers staff make for a plugin (./admin/test-servers);
// seed + connect logs (./admin/logs);
// the plugin build each server reports (./admin/builds); map pools: rotation
// and missions per server (./admin/map-pools); game modes and server configs
// (./admin/configs); the plugins each server reported, and what is off
// (./admin/plugins); plugins admins upload (./admin/plugin-uploads);
// reloads on running servers (./admin/plugin-reloads); the sponsor of a registry server (./admin/sponsors);
// server templates: pool, plugins, settings, game modes (./admin/templates);
// the sky, light and fog theme of each server (./admin/themes) and the themes
// staff mix themselves (./admin/theme-presets);
// mission pools: which MvM missions the servers play (./admin/mission-pools);
// missions players sent in for them (./admin/mission-submissions); the weapon
// lists of the servers and their versions (./admin/balance); the changes
// players voted for (./admin/balance-suggestions); maps staff upload or take
// from the Steam Workshop (./admin/map-adds); maps sponsors uploaded
// (./admin/sponsored-maps) and their plugins (./admin/sponsored-plugins); the
// map of the week (./admin/map-week); one mission file for a map that is there
// already (./admin/mission-uploads).
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { balanceRoutes } from "./admin/balance";
import { balanceSuggestionRoutes } from "./admin/balance-suggestions";
import { buildsRoutes } from "./admin/builds";
import { configRoutes } from "./admin/configs";
import { consoleRoutes } from "./admin/console";
import { consoleMessageRoutes } from "./admin/console-messages";
import { contentRoutes } from "./admin/content";
import { hostRoutes } from "./admin/hosts";
import { hostFileRoutes } from "./admin/hosts-files";
import { logsRoutes } from "./admin/logs";
import { mapAddRoutes } from "./admin/map-adds";
import { mapPoolRoutes } from "./admin/map-pools";
import { mapWeekRoutes } from "./admin/map-week";
import { missionPoolRoutes } from "./admin/mission-pools";
import { missionSubmissionRoutes } from "./admin/mission-submissions";
import { missionUploadRoutes } from "./admin/mission-uploads";
import { pluginReloadRoutes } from "./admin/plugin-reloads";
import { pluginUploadRoutes } from "./admin/plugin-uploads";
import { pluginRoutes } from "./admin/plugins";
import { rconRoutes } from "./admin/rcon";
import { rconSuggestionRoutes } from "./admin/rcon-suggestions";
import { registryRoutes } from "./admin/registry";
import { serverChangeRoutes } from "./admin/server-changes";
import { sponsoredMapReviewRoutes } from "./admin/sponsored-maps";
import { sponsoredPluginReviewRoutes } from "./admin/sponsored-plugins";
import { sponsorRoutes } from "./admin/sponsors";
import { templateRoutes } from "./admin/templates";
import { testServerRoutes } from "./admin/test-servers";
import { themePresetRoutes } from "./admin/theme-presets";
import { themeRoutes } from "./admin/themes";

export const adminRoutes = new Hono<AppEnv>()
	.route("/", rconRoutes)
	.route("/", rconSuggestionRoutes)
	.route("/", consoleRoutes)
	.route("/", consoleMessageRoutes)
	.route("/", contentRoutes)
	.route("/", registryRoutes)
	.route("/", sponsorRoutes)
	.route("/", mapPoolRoutes)
	.route("/", missionPoolRoutes)
	.route("/", missionUploadRoutes)
	.route("/", serverChangeRoutes)
	.route("/", mapAddRoutes)
	.route("/", sponsoredMapReviewRoutes)
	.route("/", sponsoredPluginReviewRoutes)
	.route("/", mapWeekRoutes)
	.route("/", missionSubmissionRoutes)
	.route("/", configRoutes)
	.route("/", templateRoutes)
	.route("/", themePresetRoutes)
	.route("/", themeRoutes)
	.route("/", pluginRoutes)
	.route("/", pluginUploadRoutes)
	.route("/", pluginReloadRoutes)
	.route("/", balanceSuggestionRoutes)
	.route("/", balanceRoutes)
	.route("/", hostRoutes)
	.route("/", hostFileRoutes)
	.route("/", testServerRoutes)
	.route("/", buildsRoutes)
	.route("/", logsRoutes);
