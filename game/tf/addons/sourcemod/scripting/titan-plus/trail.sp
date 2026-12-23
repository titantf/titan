// titan-plus: Titan+ custom sprite trail (legacy titan/plus/trail/custom.sp,
// §16 rows 168–170). `!ctrail` picks the type (0 Disable, 1 Solid, 2 Thick
// Outline, 3 Thin Outline; `!ctrail <type>` sets it at once, for the !settings
// menu), `!ctc <hex>` the colour. The env_spritetrail is
// parented to the player on spawn and removed on death and while they are
// hidden (titan/hidden.inc).

static const char g_sTrailSprites[][] =
{
	"",
	"materials/sprites/spotlight.vmt",
	"materials/sprites/laser.vmt",
	"materials/sprites/laserbeam.vmt"
};

static const char g_sTrailTypes[][] = { "Disable", "Solid", "Thick Outline", "Thin Outline" };

int g_iTrail[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

void Trail_Init()
{
	RegConsoleCmd("sm_ctrail", Command_CustomTrail, "Pick your Titan+ custom trail");
	RegConsoleCmd("sm_ctc", Command_CustomTrailColor, "Set your Titan+ custom trail colour (hex)");
}

void Trail_Precache()
{
	for (int i = 1; i < sizeof(g_sTrailSprites); i++)
	{
		PrecacheModel(g_sTrailSprites[i], true);
	}
}

public Action Command_CustomTrail(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	int type;
	if (args > 0 && GetCmdArgIntEx(1, type) && type >= 0 && type < sizeof(g_sTrailTypes))
	{
		Trail_SetType(client, type);
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_CustomTrail);
	Titan_MenuTitle(menu, "Select a Trail Type");
	char id[4];
	for (int i = 0; i < sizeof(g_sTrailTypes); i++)
	{
		IntToString(i, id, sizeof(id));
		menu.AddItem(id, g_sTrailTypes[i]);
	}
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_CustomTrail(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char id[4];
		menu.GetItem(item, id, sizeof(id));
		Trail_SetType(client, StringToInt(id));
	}
	return 0;
}

static void Trail_SetType(int client, int type)
{
	if (!Plus_SetInt(client, "trailType", type, "trailType"))
	{
		Plus_Reply(client, "Your custom trail could not be saved right now.");
		return;
	}
	g_Plus[client].trailType = type;
	Plus_Reply(client, "Your custom trail has been updated.");
	Trail_Remove(client);
	if (type > 0)
	{
		CreateTimer(0.1, Timer_CustomTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Command_CustomTrailColor(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	char hex[PLUS_HEX_MAX];
	GetCmdArgString(hex, sizeof(hex));
	TrimString(hex);
	if (!Plus_IsHex(hex))
	{
		Plus_Reply(client, "The hex value you have provided is invalid.");
		return Plugin_Handled;
	}
	if (!Plus_SetString(client, "trailColor", hex, "trailColor"))
	{
		Plus_Reply(client, "Your custom trail color could not be saved right now.");
		return Plugin_Handled;
	}
	strcopy(g_Plus[client].trailColor, sizeof(PlusState::trailColor), hex);
	Plus_Reply(client, "Your custom trail color has been updated.");
	Trail_Remove(client);
	if (g_Plus[client].trailType > 0)
	{
		CreateTimer(0.1, Timer_CustomTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Handled;
}

public Action Timer_CustomTrail(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Plus_IsHuman(client) && g_Plus[client].plus && g_Plus[client].trailType > 0 && IsPlayerAlive(client)
		&& !Titan_IsHidden(client) && g_iTrail[client] == INVALID_ENT_REFERENCE)
	{
		Trail_Equip(client);
	}
	return Plugin_Stop;
}

bool Trail_Equip(int client)
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	int entity = CreateEntityByName("env_spritetrail");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return false;
	}
	char targetName[MAX_NAME_LENGTH];
	Format(targetName, sizeof(targetName), "customtrail_%d", GetClientUserId(client));
	DispatchKeyValue(client, "targetname", targetName);
	DispatchKeyValue(entity, "parentname", targetName);
	DispatchKeyValueFloat(entity, "lifetime", 3.0);
	DispatchKeyValueFloat(entity, "endwidth", 6.0);
	DispatchKeyValueFloat(entity, "startwidth", 15.0);
	DispatchKeyValue(entity, "spritename", g_sTrailSprites[g_Plus[client].trailType]);
	DispatchKeyValue(entity, "renderamt", "255");
	int r, g, b;
	Plus_HexToRgb(g_Plus[client].trailColor, r, g, b);
	char color[32];
	Format(color, sizeof(color), "%d %d %d", r, g, b);
	DispatchKeyValue(entity, "rendercolor", color);
	DispatchKeyValue(entity, "rendermode", "1");
	DispatchSpawn(entity);
	float origin[3];
	GetClientAbsOrigin(client, origin);
	origin[2] += 10.0;
	TeleportEntity(entity, origin, NULL_VECTOR, NULL_VECTOR);
	SetVariantString(targetName);
	AcceptEntityInput(entity, "SetParent");
	g_iTrail[client] = EntIndexToEntRef(entity);
	return true;
}

void Trail_Remove(int client)
{
	int entity = EntRefToEntIndex(g_iTrail[client]);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		RemoveEntity(entity);
	}
	g_iTrail[client] = INVALID_ENT_REFERENCE;
}
