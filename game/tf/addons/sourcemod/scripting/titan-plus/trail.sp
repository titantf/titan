// titan-plus: Titan+ custom sprite trail (legacy titan/plus/trail/custom.sp,
// §16 rows 168–170). `!ctrail` picks the type (0 Disable, 1 Solid, 2 Thick
// Outline, 3 Thin Outline; `!ctrail <type>` sets it at once, for the !settings
// menu), `!ctc <hex>` the colour (color.sp). The env_spritetrail is
// parented to the player on spawn and removed on death, while they are
// hidden (titan/hidden.inc) and when their Titan+ ends (Trail_CheckStatus).

static const char g_sTrailSprites[][] =
{
	"",
	"materials/sprites/spotlight.vmt",
	"materials/sprites/laser.vmt",
	"materials/sprites/laserbeam.vmt"
};

static const char g_sTrailTypes[][] = { "Disable", "Solid", "Thick Outline", "Thin Outline" };

int g_iTrail[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
/** Type and colour g_iTrail was made with. */
static int s_iTrailType[MAXPLAYERS + 1];
static char s_sTrailColor[MAXPLAYERS + 1][PLUS_HEX_MAX];

void Trail_Init()
{
	RegConsoleCmd("sm_ctrail", Command_CustomTrail, "Pick your Titan+ custom trail");
	RegConsoleCmd("sm_ctc", Command_CustomTrailColor, "Set your Titan+ custom trail colour: sm_ctc <hex or reset>");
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
	Trail_Menu(client);
	return Plugin_Handled;
}

/** The types, the worn one ticked; it stays open after a pick, so the next one can be tried. */
static void Trail_Menu(int client)
{
	Menu menu = new Menu(Menu_CustomTrail);
	Titan_MenuTitle(menu, "Select a Trail Type");
	char id[4], label[32];
	for (int i = 0; i < sizeof(g_sTrailTypes); i++)
	{
		bool worn = i == g_Plus[client].trailType;
		IntToString(i, id, sizeof(id));
		FormatEx(label, sizeof(label), "%s%s", g_sTrailTypes[i], worn ? " ✓" : "");
		menu.AddItem(id, label, worn ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	menu.ExitBackButton = true;   // back to the Titan+ menu (menu.sp)
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_CustomTrail(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			PlusMenu_Show(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char id[4];
		menu.GetItem(item, id, sizeof(id));
		Trail_SetType(client, StringToInt(id));
		Trail_Menu(client);
	}
	return 0;
}

/** "Solid", or "Disabled" for no trail. */
void Trail_TypeName(int type, char[] out, int maxlen)
{
	strcopy(out, maxlen, type > 0 ? g_sTrailTypes[type] : "Disabled");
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
	Color_Command(client, PlusColor_Trail);
	return Plugin_Handled;
}

/** `hex` is checked by the caller; "" is white. */
void Trail_SetColor(int client, const char[] hex)
{
	if (!Plus_SetString(client, "trailColor", hex, "trailColor"))
	{
		Plus_Reply(client, "Your custom trail color could not be saved right now.");
		return;
	}
	strcopy(g_Plus[client].trailColor, sizeof(PlusState::trailColor), hex);
	Plus_Reply(client, "Your custom trail color has been updated.");
	Trail_Remove(client);
	if (g_Plus[client].trailType > 0)
	{
		CreateTimer(0.1, Timer_CustomTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

/**
 * The account was loaded or changed: a trail that is not the saved one goes, and the saved one comes. So Titan+ that
 * ends takes the trail of a living player too, one that starts shows it, and a change the server refused goes back.
 */
void Trail_CheckStatus(int client)
{
	if (!IsPlayerAlive(client))
	{
		return;
	}
	int wanted = g_Plus[client].plus ? g_Plus[client].trailType : 0;
	int drawn = EntRefToEntIndex(g_iTrail[client]) > MaxClients ? s_iTrailType[client] : 0;
	if (!Trail_Differs(wanted, g_Plus[client].trailColor, drawn, s_sTrailColor[client]))
	{
		return;
	}
	Trail_Remove(client);
	if (wanted > 0)
	{
		CreateTimer(0.1, Timer_CustomTrail, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_CustomTrail(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Plus_IsHuman(client) && g_Plus[client].plus && g_Plus[client].trailType > 0 && IsPlayerAlive(client)
		&& !Titan_IsHidden(client) && EntRefToEntIndex(g_iTrail[client]) <= MaxClients) // also when the map's cleanup took it
	{
		Trail_Equip(client);
	}
	return Plugin_Stop;
}

bool Trail_Equip(int client)
{
	int entity = Trail_Create(client, g_Plus[client].trailType, g_Plus[client].trailColor);
	if (entity == -1)
	{
		return false;
	}
	g_iTrail[client] = EntIndexToEntRef(entity);
	s_iTrailType[client] = g_Plus[client].trailType;
	strcopy(s_sTrailColor[client], sizeof(s_sTrailColor[]), g_Plus[client].trailColor);
	Effects_SetFlags(entity);
	SDKHook(entity, SDKHook_SetTransmit, Hook_CustomTrailTransmit);
	return true;
}

/** A trail of `type` in colour `hex` behind `client`, or -1. The caller hooks who sees it. */
int Trail_Create(int client, int type, const char[] hex)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	int entity = CreateEntityByName("env_spritetrail");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return -1;
	}
	char targetName[MAX_NAME_LENGTH];
	Format(targetName, sizeof(targetName), "customtrail_%d", GetClientUserId(client));
	DispatchKeyValue(client, "targetname", targetName);
	DispatchKeyValue(entity, "parentname", targetName);
	DispatchKeyValueFloat(entity, "lifetime", 3.0);
	DispatchKeyValueFloat(entity, "endwidth", 6.0);
	DispatchKeyValueFloat(entity, "startwidth", 15.0);
	DispatchKeyValue(entity, "spritename", g_sTrailSprites[type]);
	DispatchKeyValue(entity, "renderamt", "255");
	int r, g, b;
	Plus_HexToRgb(hex, r, g, b);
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
	return entity;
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
