// The three small plugins of game/tests/template-map.sh (titantf/titan#3954, #3955), never on a live server:
//   template-map-test   says what is loaded and how the settings stand; has the setting tm_server
//   template-map-extra  (TM_EXTRA) off for the server and on for one map; has the setting tm_extra and a config file
//   template-map-usual  (TM_USUAL) on for the server and off for that map
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

public Plugin myinfo = { name = "server template test", author = "Titan", description = "", version = "1", url = "https://titan.tf" };

#if defined TM_EXTRA

static ConVar g_cvExtra;

public void OnPluginStart()
{
	g_cvExtra = CreateConVar("tm_extra", "1", "A setting of a plugin that loads for one map");
	AutoExecConfig(true, "template-map-extra");
}

public void OnConfigsExecuted()
{
	LogMessage("TM own config ran: tm_extra=%d", g_cvExtra.IntValue);
}

#elseif defined TM_USUAL

public void OnPluginStart()
{
	LogMessage("TM usual loaded");
}

#else

public void OnPluginStart()
{
	CreateConVar("tm_server", "1", "A setting of a plugin that is always there");
	RegServerCmd("tm_ask", Command_Ask);
}

public void OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("TM map %s", map);
}

static void Setting(const char[] name, char[] value, int maxlen)
{
	ConVar cvar = FindConVar(name);
	if (cvar == null)
	{
		strcopy(value, maxlen, "none");
		return;
	}
	cvar.GetString(value, maxlen);
}

static bool Runs(const char[] file)
{
	Handle plugin = FindPluginByFile(file);
	return plugin != null && GetPluginStatus(plugin) == Plugin_Running;
}

public Action Command_Ask(int args)
{
	char extra[16], server[16];
	Setting("tm_extra", extra, sizeof(extra));
	Setting("tm_server", server, sizeof(server));
	LogMessage("TM state extra=%s usual=%s tm_extra=%s tm_server=%s",
		Runs("template-map-extra.smx") ? "plugins" : Runs("disabled/template-map-extra.smx") ? "disabled" : "off",
		Runs("template-map-usual.smx") ? "plugins" : "off", extra, server);
	return Plugin_Handled;
}

#endif
