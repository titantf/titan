// titan-players: the `bunnyHop` setting (#167), a player's own switch for
// bunny hopping on the servers that load the bunny hop plugin (bunnyhop.smx,
// a Fysics Control fork: Deathrun, Trade, Minigames, Sandbox). Saved on the
// account like the other settings (!settings, the website, !bhop).
//
// The bunny hop plugin has a per-slot switch, `sm_bhop_enabled <target> 0|1`,
// that only takes living players. It starts at the server's fc_bhop_enabled
// when the plugin loads (every map, through the map configs) and is kept for
// the slot across players, so the last value sent here is kept per slot too
// and forgotten on map start. The server switch fc_bhop_enabled 0 still turns
// it off for everyone.

/** Plain `!bhop`: the other way round from what is saved. */
#define BHOP_SWITCH -1

static bool g_bBhopWanted[MAXPLAYERS + 1] = { true, ... };
static bool g_bBhopSlotOff[MAXPLAYERS + 1];

void Bhop_Init()
{
	RegConsoleCmd("sm_bhop", Command_Bhop, "Turn bunny hopping on or off for you: !bhop [on|off]");
	RegConsoleCmd("sm_bunnyhop", Command_Bhop, "Turn bunny hopping on or off for you: !bhop [on|off]");
	HookEvent("player_spawn", Event_BhopSpawn, EventHookMode_Post);
}

void Bhop_OnMapStart()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		g_bBhopSlotOff[client] = false;
	}
}

void Bhop_OnClientPutInServer(int client)
{
	g_bBhopWanted[client] = true;
}

/** Reads the saved choice (on when unknown) when the settings load or change, and applies it. */
void Bhop_Load(int client)
{
	int on;
	g_bBhopWanted[client] = !g_bApi || !TitanAPI_GetSetting(client, "bunnyHop", on) || on != 0;
	Bhop_Apply(client);
}

/** The settings menu changed it: keep the new value and apply it now. */
void Bhop_Set(int client, bool on)
{
	g_bBhopWanted[client] = on;
	Bhop_Apply(client);
}

/** Sends the player's choice to the bunny hop plugin when its slot switch differs. Off is sent again at every
 *  spawn, since the plugin puts every slot back to fc_bhop_enabled when that cvar changes. */
static void Bhop_Apply(int client, bool spawn = false)
{
	if (!Players_IsHuman(client) || !IsPlayerAlive(client) || !CommandExists("sm_bhop_enabled"))
	{
		return;
	}
	bool off = !g_bBhopWanted[client];
	if (off == g_bBhopSlotOff[client] && !(spawn && off))
	{
		return;
	}
	ServerCommand("sm_bhop_enabled #%d %d", GetClientUserId(client), off ? 0 : 1);
	g_bBhopSlotOff[client] = off;
}

public void Event_BhopSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		Bhop_Apply(client, true);
	}
}

public Action Command_Bhop(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	int choice = BHOP_SWITCH;
	if (args >= 1)
	{
		char arg[8];
		GetCmdArg(1, arg, sizeof(arg));
		if (StrEqual(arg, "on", false) || StrEqual(arg, "1"))
		{
			choice = 1;
		}
		else if (StrEqual(arg, "off", false) || StrEqual(arg, "0"))
		{
			choice = 0;
		}
		else
		{
			Players_Reply(client, "Usage: !bhop to switch it, or !bhop on / !bhop off.");
			return Plugin_Handled;
		}
	}
	Titan_LoadingUntil(client, Players_SettingsReady, Bhop_Save, choice, "Loading your settings");
	return Plugin_Handled;
}

/** 1 = on, 0 = off, BHOP_SWITCH = the other way round from the saved choice. */
static void Bhop_Save(int client, any choice)
{
	bool on = choice == BHOP_SWITCH ? !g_bBhopWanted[client] : choice == 1;
	TitanAPI_SetSetting(client, "bunnyHop", on ? 1 : 0);
	Bhop_Set(client, on);
	if (CommandExists("sm_autohop"))
	{
		// Bunny Hop and Combat Surf maps: Classic Movement hops there, with its own switch.
		Players_Reply(client, "Bunny hopping is %s for you on other maps. This map has its own switch: !autohop.", on ? "on" : "off");
	}
	else if (!CommandExists("sm_bhop_enabled"))
	{
		Players_Reply(client, "Bunny hopping is %s for you. This map has none; it counts where it does, such as Deathrun.", on ? "on" : "off");
	}
	else if (IsPlayerAlive(client))
	{
		Players_Reply(client, "Bunny hopping is %s for you, on every server that has it.", on ? "on" : "off");
	}
	else
	{
		Players_Reply(client, "Bunny hopping is %s for you from your next spawn, on every server that has it.", on ? "on" : "off");
	}
}
