// titan-hud: the Building Title above an Engineer's buildings (#1346). The
// "Building Title" item in the loadout's Building Title slot (snapshot
// `loadout.slots.buildingtitle`: the item name after "Building Title: ", and
// its colour, 6 hex digits, in `function`) floats over every sentry gun,
// dispenser and teleporter its owner builds, with the same point_worldtext as
// the title over the head (overhead.sp):
// - parented to the building, a fixed height above it per kind; the colour is
//   lifted to read on black like a title's (Hud_TitleColor), white without one;
// - not on a blueprint or a carried building, gone with the building, made
//   again on every building within BTITLE_TICK when the owner equips another;
// - sent only to players within 2000 units;
// - each minute one log line per owner: the title and on how many buildings it
//   shows (proof that building titles are drawn).
// Off on Slender Fortress, like the title over the head.

#define BTITLE_PREFIX      "Building Title: "
#define BTITLE_SIZE        10.0
#define BTITLE_RANGE       2000.0
#define BTITLE_TICK        0.5
#define BTITLE_LOG_TICKS   120     // 60 s of BTITLE_TICK
#define BTITLE_SENTRY_Z    80.0
#define BTITLE_DISPENSER_Z 96.0
#define BTITLE_TELE_Z      36.0

static const char g_sBTitleClasses[][] = { "obj_sentrygun", "obj_dispenser", "obj_teleporter" };

char g_sBTitle[MAXPLAYERS + 1][64];
int g_iBTitleRgb[MAXPLAYERS + 1][3];
int g_iBTitleText[TITAN_ENTITY_SLOTS] = {INVALID_ENT_REFERENCE, ...};   // building → its text
int g_iBTitleOwner[TITAN_ENTITY_SLOTS];                                 // building → its owner
float g_vBTitlePos[TITAN_ENTITY_SLOTS][3];                              // text → where it floats
float g_vBTitleViewer[MAXPLAYERS + 1][3];
bool g_bBTitleViewer[MAXPLAYERS + 1];
int g_iBTitleLogTick;

/** Read the worn Building Title of `client` from the loadout and redo the texts on their buildings. */
void BTitle_Load(int client)
{
	char name[96], hex[32];
	g_sBTitle[client][0] = '\0';
	if (TitanAPI_GetString(client, "loadout.slots.buildingtitle.name", name, sizeof(name))
		&& name[0] != '\0' && !StrEqual(name, "None"))
	{
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		int prefix = strlen(BTITLE_PREFIX);
		if (strncmp(name, BTITLE_PREFIX, prefix) == 0)
		{
			strcopy(g_sBTitle[client], sizeof(g_sBTitle[]), name[prefix]);
		}
		else
		{
			strcopy(g_sBTitle[client], sizeof(g_sBTitle[]), name);
		}
		TrimString(g_sBTitle[client]);
	}
	if (!TitanAPI_GetString(client, "loadout.slots.buildingtitle.function", hex, sizeof(hex)))
	{
		hex[0] = '\0';
	}
	int rgb[3];
	Hud_TitleColor(hex, rgb);
	g_iBTitleRgb[client][0] = rgb[0];
	g_iBTitleRgb[client][1] = rgb[1];
	g_iBTitleRgb[client][2] = rgb[2];
	Unusual_LoadBuilding(client);
	BTitle_RemoveOwner(client);
	BTitle_SyncOwner(client);
}

void BTitle_ResetClient(int client)
{
	BTitle_RemoveOwner(client);
	g_sBTitle[client][0] = '\0';
	g_bBTitleViewer[client] = false;
	Unusual_ResetClient(client);
}

/** The title floats this high over a building of this class. */
static float BTitle_Height(const char[] classname)
{
	if (StrEqual(classname, "obj_sentrygun"))
	{
		return BTITLE_SENTRY_Z;
	}
	return StrEqual(classname, "obj_dispenser") ? BTITLE_DISPENSER_Z : BTITLE_TELE_Z;
}

/** The text over `building`, or -1. */
static int BTitle_TextOf(int building)
{
	return Titan_EntSlot(building) ? EntRefToEntIndex(g_iBTitleText[building]) : -1;
}

/** Take the text off `building` (carried, destroyed, its owner changed title). */
void BTitle_Remove(int building)
{
	if (!Titan_EntSlot(building))
	{
		return;
	}
	Unusual_RemoveBuilding(building);
	int text = EntRefToEntIndex(g_iBTitleText[building]);
	g_iBTitleText[building] = INVALID_ENT_REFERENCE;
	g_iBTitleOwner[building] = 0;
	if (text > MaxClients)
	{
		RemoveEntity(text);
	}
}

static void BTitle_RemoveOwner(int client)
{
	int end = Titan_EntityEnd();
	for (int building = MaxClients + 1; building < end; building++)
	{
		if (g_iBTitleOwner[building] == client)
		{
			BTitle_Remove(building);
		}
	}
}

/** Put the text on `building` when its owner wears a Building Title and it stands built, else take it off. */
void BTitle_Sync(int building)
{
	if (!Titan_EntSlot(building) || !IsValidEntity(building))
	{
		return;
	}
	char classname[32];
	GetEntityClassname(building, classname, sizeof(classname));
	if (strncmp(classname, "obj_", 4) != 0)
	{
		return;
	}
	int owner = GetEntPropEnt(building, Prop_Send, "m_hBuilder");
	bool wanted = owner > 0 && owner <= MaxClients && Hud_IsHuman(owner) && g_sBTitle[owner][0] != '\0'
		&& GetEntProp(building, Prop_Send, "m_bPlacing") == 0 && GetEntProp(building, Prop_Send, "m_bCarried") == 0
		&& !Hud_IsSF2();
	int text = BTitle_TextOf(building);
	if (!wanted || (text > MaxClients && g_iBTitleOwner[building] != owner))
	{
		BTitle_Remove(building);
		text = -1;
	}
	if (!wanted || text > MaxClients)
	{
		return;
	}
	int color[4];
	color[0] = g_iBTitleRgb[owner][0];
	color[1] = g_iBTitleRgb[owner][1];
	color[2] = g_iBTitleRgb[owner][2];
	color[3] = 255;
	float height = BTitle_Height(classname);
	text = Titan_CreateWorldText(building, g_sBTitle[owner], height, BTITLE_SIZE, color);
	if (text <= 0 || !Titan_EntSlot(text))
	{
		if (text > 0)
		{
			RemoveEntity(text);
		}
		return;
	}
	GetEntPropVector(building, Prop_Data, "m_vecAbsOrigin", g_vBTitlePos[text]);
	g_vBTitlePos[text][2] += height;
	SDKHook(text, SDKHook_SetTransmit, BTitle_Transmit);
	g_iBTitleText[building] = EntIndexToEntRef(text);
	g_iBTitleOwner[building] = owner;
	Unusual_AddBuilding(building, owner, height);
}

static void BTitle_SyncOwner(int client)
{
	for (int c = 0; c < sizeof(g_sBTitleClasses); c++)
	{
		int building = -1;
		while ((building = FindEntityByClassname(building, g_sBTitleClasses[c])) != -1)
		{
			if (GetEntPropEnt(building, Prop_Send, "m_hBuilder") == client)
			{
				BTitle_Sync(building);
			}
		}
	}
}

/** player_builtobject and player_dropobject: the text once the building stands (next frame). */
public void Event_BTitleBuilt(Event event, const char[] name, bool dontBroadcast)
{
	int building = event.GetInt("index");
	if (Titan_EntSlot(building))
	{
		RequestFrame(Frame_BTitleSync, EntIndexToEntRef(building));
	}
}

public void Frame_BTitleSync(int ref)
{
	int building = EntRefToEntIndex(ref);
	if (building > MaxClients)
	{
		BTitle_Sync(building);
	}
}

/** player_carryobject: no text over a building in the Engineer's hands. */
public void Event_BTitleCarried(Event event, const char[] name, bool dontBroadcast)
{
	BTitle_Remove(event.GetInt("index"));
}

/** A building or a text is gone: forget it. */
void BTitle_OnEntityDestroyed(int entity)
{
	if (Titan_EntSlot(entity) && g_iBTitleOwner[entity] != 0)
	{
		BTitle_Remove(entity);
	}
}

/** Every 0.5 s: where the viewers stand (for the transmit hook) and every building's text up to date. */
public Action Timer_BuildingTitles(Handle timer)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		g_bBTitleViewer[i] = Hud_IsHuman(i);
		if (g_bBTitleViewer[i])
		{
			GetClientEyePosition(i, g_vBTitleViewer[i]);
		}
	}
	for (int c = 0; c < sizeof(g_sBTitleClasses); c++)
	{
		int building = -1;
		while ((building = FindEntityByClassname(building, g_sBTitleClasses[c])) != -1)
		{
			BTitle_Sync(building);
		}
	}
	if (++g_iBTitleLogTick >= BTITLE_LOG_TICKS)
	{
		g_iBTitleLogTick = 0;
		BTitle_Log();
		Unusual_Log();
	}
	return Plugin_Continue;
}

/** Once a minute, one line per owner whose title is up: the title and on how many buildings. */
static void BTitle_Log()
{
	int count[MAXPLAYERS + 1];
	int end = Titan_EntityEnd();
	for (int building = MaxClients + 1; building < end; building++)
	{
		int owner = g_iBTitleOwner[building];
		if (owner > 0 && BTitle_TextOf(building) > MaxClients)
		{
			count[owner]++;
		}
	}
	for (int owner = 1; owner <= MaxClients; owner++)
	{
		if (count[owner] > 0 && IsClientInGame(owner))
		{
			LogMessage("Building titles: \"%s\" above %d buildings of %N", g_sBTitle[owner], count[owner], owner);
		}
	}
}

public Action BTitle_Transmit(int entity, int viewer)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
	if (viewer < 1 || viewer > MaxClients || !g_bBTitleViewer[viewer] || !Titan_EntSlot(entity))
	{
		return Plugin_Handled;
	}
	return GetVectorDistance(g_vBTitlePos[entity], g_vBTitleViewer[viewer], true) <= BTITLE_RANGE * BTITLE_RANGE
		? Plugin_Continue : Plugin_Handled;
}

/** Plugin unload or reload: no text left behind without its hook. */
void BTitle_RemoveAll()
{
	int end = Titan_EntityEnd();
	for (int building = MaxClients + 1; building < end; building++)
	{
		if (g_iBTitleOwner[building] != 0)
		{
			BTitle_Remove(building);
		}
	}
}
