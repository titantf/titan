// titan-effects: dispenser themes (legacy titan/item/type/dispenser.sp). A
// dispenser built by a player with a theme equipped loops the theme's music
// (function "<sound>,<loop seconds>") until it is destroyed, removed or carried.
// The legacy 0.01 s repeat timer that waited for placement is a 0.1 s one.

#define DISPENSER_DIR_FORMAT "Titan2.1/Content/Items/22/%s.mp3"

char g_sDispSound[TITAN_ENTITY_SLOTS][PLATFORM_MAX_PATH];
float g_fDispLength[TITAN_ENTITY_SLOTS];
int g_iDispRef[TITAN_ENTITY_SLOTS] = { INVALID_ENT_REFERENCE, ... };
Handle g_hDispTimer[TITAN_ENTITY_SLOTS];

void Dispenser_Init()
{
	HookEvent("player_builtobject", Event_DispenserBuilt);
	HookEvent("object_destroyed", Event_DispenserGone, EventHookMode_Pre);
	HookEvent("object_removed", Event_DispenserGone, EventHookMode_Pre);
	HookEvent("player_carryobject", Event_DispenserGone, EventHookMode_Pre);
}

void Dispenser_OnMapStart()
{
	// Map-change timers are gone (TIMER_FLAG_NO_MAPCHANGE); forget their handles.
	for (int i = 0; i < TITAN_ENTITY_SLOTS; i++)
	{
		g_hDispTimer[i] = null;
		g_iDispRef[i] = INVALID_ENT_REFERENCE;
		g_sDispSound[i][0] = '\0';
	}
}

public void Event_DispenserBuilt(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("object") != view_as<int>(TFObject_Dispenser))
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	int entity = event.GetInt("index");
	if (!Effects_IsHuman(client) || !Titan_EntSlot(entity)
		|| !Voice_IsSafeName(g_sDispenserTheme[client]))
	{
		return;
	}
	Dispenser_Stop(entity);
	Format(g_sDispSound[entity], sizeof(g_sDispSound[]), DISPENSER_DIR_FORMAT, g_sDispenserTheme[client]);
	g_fDispLength[entity] = g_fDispenserLength[client];
	g_iDispRef[entity] = EntIndexToEntRef(entity);

	char color[16];
	TitanItems_RarityColor(g_sDispenserQuality[client], color, sizeof(color));
	char themeName[EFFECT_NAME_LEN];
	strcopy(themeName, sizeof(themeName), g_sDispenserName[client]);
	Titan_RemoveHexColors(themeName, sizeof(themeName));
	char message[256];
	Format(message, sizeof(message), "%sNow Playing: \x07%s%s", C_WHITE, color, themeName);
	Effects_PrintItemMessage(client, message);

	g_hDispTimer[entity] = CreateTimer(0.1, Timer_DispenserPlaced, g_iDispRef[entity], TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public void Event_DispenserGone(Event event, const char[] name, bool dontBroadcast)
{
	int entity = event.GetInt("index");
	if (Titan_EntSlot(entity))
	{
		Dispenser_Stop(entity);
	}
}

static bool Dispenser_IsAlive(int ref, int &entity)
{
	entity = EntRefToEntIndex(ref);
	if (!Titan_EntSlot(entity) || g_iDispRef[entity] != ref)
	{
		return false;
	}
	char classname[32];
	GetEntityClassname(entity, classname, sizeof(classname));
	return StrEqual(classname, "obj_dispenser");
}

/** Waits until the dispenser is placed, then starts the loop. */
public Action Timer_DispenserPlaced(Handle timer, int ref)
{
	int entity;
	if (!Dispenser_IsAlive(ref, entity))
	{
		if (Titan_EntSlot(entity) && g_hDispTimer[entity] == timer)
		{
			g_hDispTimer[entity] = null;
		}
		return Plugin_Stop;
	}
	if (GetEntProp(entity, Prop_Send, "m_bPlacing"))
	{
		return Plugin_Continue;
	}
	g_hDispTimer[entity] = CreateTimer(0.0, Timer_DispenserLoop, ref, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_DispenserLoop(Handle timer, int ref)
{
	int entity;
	if (!Dispenser_IsAlive(ref, entity))
	{
		return Plugin_Stop;
	}
	g_hDispTimer[entity] = null;
	// Three emits, as legacy did, to make the theme audible over the dispenser hum.
	for (int i = 0; i < 3; i++)
	{
		Sound_Dispenser(g_sDispSound[entity], entity);
	}
	if (g_fDispLength[entity] > 0.0)
	{
		g_hDispTimer[entity] = CreateTimer(g_fDispLength[entity], Timer_DispenserLoop, ref, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Stop;
}

/** Legacy RemoveSound: stop the loop and the playing sample. */
void Dispenser_Stop(int entity)
{
	if (g_hDispTimer[entity] != null)
	{
		KillTimer(g_hDispTimer[entity]);
		g_hDispTimer[entity] = null;
	}
	if (g_sDispSound[entity][0] != '\0' && IsValidEntity(entity))
	{
		StopSound(entity, SNDCHAN_DISPENSER, g_sDispSound[entity]);
	}
	g_sDispSound[entity][0] = '\0';
	g_iDispRef[entity] = INVALID_ENT_REFERENCE;
}

void Dispenser_StopAll()
{
	for (int i = MaxClients + 1; i < TITAN_ENTITY_SLOTS; i++)
	{
		if (g_iDispRef[i] != INVALID_ENT_REFERENCE)
		{
			Dispenser_Stop(i);
		}
	}
}
