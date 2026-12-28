// A plugin update with another default for a setting (#4048): every plugin of game/plugins.txt that makes
// settings does it through titan/common/convar.inc. The rule itself has a test on a real server
// (scripting/tests/test-titan-convar.sp).
import { expect, test } from "bun:test";

import { pluginConvars, pluginSources } from "./docs-gen";
import { listedPlugins } from "./plugin-deps";

const INCLUDE = "include/titan/common/convar.inc";

test("every plugin with settings takes a changed default", () => {
	const without = listedPlugins().filter(
		(plugin) =>
			pluginConvars(plugin).length > 0 &&
			!pluginSources(plugin).some((file) => file.rel === INCLUDE)
	);
	expect(without).toEqual([]);
});

test("the include puts its own function in place of CreateConVar", () => {
	const code =
		pluginSources("titan-server.sp").find((file) => file.rel === INCLUDE)
			?.code ?? "";
	const own = code.indexOf("stock ConVar Titan_CreateConVar(");
	const swap = code.indexOf("#define CreateConVar Titan_CreateConVar");
	expect(own).toBeGreaterThan(-1);
	expect(swap).toBeGreaterThan(own);
});
