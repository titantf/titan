// Staff tooling for the servers package (/api/servers/admin/*):
// RCON queue (./admin/rcon) and what its box suggests
// (./admin/rcon-suggestions); in-game news, plugin version, commands, newest
// maps, map requests (./admin/content); server registry + plugin tokens,
// integration config (./admin/registry); the machines the servers run on:
// status, console, power, files, backups (./admin/hosts, ./admin/hosts-files);
// seed + connect logs (./admin/logs);
// the plugin build each server reports (./admin/builds); map pools: rotation
// and missions per server (./admin/map-pools); mode packs and server configs
// (./admin/configs); the plugins of each server, switched on and off
// (./admin/plugins); the sponsor of a registry server (./admin/sponsors);
// server templates: pool, plugins, settings and packs (./admin/templates);
// mission pools: which MvM missions the servers play (./admin/mission-pools);
// missions players sent in for them (./admin/mission-submissions).
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { buildsRoutes } from "./admin/builds";
import { configRoutes } from "./admin/configs";
import { contentRoutes } from "./admin/content";
import { hostRoutes } from "./admin/hosts";
import { hostFileRoutes } from "./admin/hosts-files";
import { logsRoutes } from "./admin/logs";
import { mapPoolRoutes } from "./admin/map-pools";
import { missionPoolRoutes } from "./admin/mission-pools";
import { missionSubmissionRoutes } from "./admin/mission-submissions";
import { pluginRoutes } from "./admin/plugins";
import { rconRoutes } from "./admin/rcon";
import { rconSuggestionRoutes } from "./admin/rcon-suggestions";
import { registryRoutes } from "./admin/registry";
import { sponsorRoutes } from "./admin/sponsors";
import { templateRoutes } from "./admin/templates";

export const adminRoutes = new Hono<AppEnv>()
	.route("/", rconRoutes)
	.route("/", rconSuggestionRoutes)
	.route("/", contentRoutes)
	.route("/", registryRoutes)
	.route("/", sponsorRoutes)
	.route("/", mapPoolRoutes)
	.route("/", missionPoolRoutes)
	.route("/", missionSubmissionRoutes)
	.route("/", configRoutes)
	.route("/", templateRoutes)
	.route("/", pluginRoutes)
	.route("/", hostRoutes)
	.route("/", hostFileRoutes)
	.route("/", buildsRoutes)
	.route("/", logsRoutes);
