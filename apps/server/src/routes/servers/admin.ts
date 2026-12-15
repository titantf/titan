// Staff tooling for the servers package (/api/servers/admin/*):
// RCON queue (./admin/rcon); in-game news, plugin version, commands, newest
// maps, map requests (./admin/content); server registry + plugin tokens,
// integration config (./admin/registry); servers on Alchemy: create, power,
// register, remove (./admin/alchemy); seed + connect logs (./admin/logs);
// the plugin build each server reports (./admin/builds).
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { buildsRoutes } from "./admin/builds";
import { contentRoutes } from "./admin/content";
import { logsRoutes } from "./admin/logs";
import { rconRoutes } from "./admin/rcon";
import { registryRoutes } from "./admin/registry";

export const adminRoutes = new Hono<AppEnv>()
	.route("/", rconRoutes)
	.route("/", contentRoutes)
	.route("/", registryRoutes)
	.route("/", buildsRoutes)
	.route("/", logsRoutes);
