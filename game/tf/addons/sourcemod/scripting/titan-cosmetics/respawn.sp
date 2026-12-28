// titan-cosmetics: respawn effects (legacy titan/misc/respawn.sp, §16 row 2).
// A particle parented to the player for 7 s on spawn (at most once per 10 s,
// not on idle/sandbox servers). Four free effects; Titan+ effects and
// "Random" for Titan+. Saved with `cosmetics.set {kind:"respawnEffect"}`.
// The setting respawnEffectUntilDeath (#331) keeps it on until death: it goes
// on death, team change, disconnect and while the player is hidden (cloak, Dead
// Ringer, invisible, disguised: titan/hidden.inc, #1446), and comes back after.

int g_iRespawnEffect[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
float g_flRespawnReadyAt[MAXPLAYERS + 1];

void Respawn_Init()
{
	RegConsoleCmd("sm_re", Command_RespawnEffects, "Pick your respawn effect: sm_re [name]");
	HookEvent("teamplay_round_win", Event_RespawnRoundWin);
}

void Respawn_OnPluginEnd()
{
	Respawn_RemoveAll();
	Titan_EndEffectsNow();
}

/** Respawn and taunt effects go before the game removes them for the next round and leaves their sparks (#4448). */
public void Event_RespawnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	CreateTimer(Titan_EffectsRoundEnd(), Timer_RespawnRoundEnd, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_RespawnRoundEnd(Handle timer)
{
	Respawn_RemoveAll();
	return Plugin_Stop;
}

static void Respawn_RemoveAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Respawn_Remove(client);
		TauntLoadout_Remove(client);
	}
}

void Respawn_OnMapStart()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_flRespawnReadyAt[client] = 0.0;
		g_iRespawnEffect[client] = INVALID_ENT_REFERENCE;
	}
}

/** Rows of the menu: Off, the free effects, Random, the Titan+ effects. */
#define RESPAWN_RANDOM (1 + sizeof(g_sRespawnFree))
#define RESPAWN_ROWS (RESPAWN_RANDOM + 1 + sizeof(g_sRespawnPlus))
#define RESPAWN_VALUE_LEN 64

/** The first row of the page that shows the player's own effect. */
static int Respawn_WornPage(int client)
{
	char value[RESPAWN_VALUE_LEN], name[RESPAWN_VALUE_LEN];
	for (int row = 0; row < RESPAWN_ROWS; row++)
	{
		Respawn_Row(row, value, name);
		if (StrEqual(value, g_Cos[client].respawn))
		{
			return row / 7 * 7;
		}
	}
	return 0;
}

/** The saved value ("" is off) and the name of a row. */
static void Respawn_Row(int row, char value[RESPAWN_VALUE_LEN], char name[RESPAWN_VALUE_LEN])
{
	if (row == 0)
	{
		value[0] = '\0';
		strcopy(name, sizeof(name), "Off");
	}
	else if (row < RESPAWN_RANDOM)
	{
		strcopy(value, sizeof(value), g_sRespawnFree[row - 1]);
		strcopy(name, sizeof(name), g_sRespawnFreeNames[row - 1]);
	}
	else if (row == RESPAWN_RANDOM)
	{
		strcopy(value, sizeof(value), "Random");
		strcopy(name, sizeof(name), "Random");
	}
	else
	{
		strcopy(value, sizeof(value), g_sRespawnPlus[row - RESPAWN_RANDOM - 1]);
		strcopy(name, sizeof(name), g_sRespawnPlusNames[row - RESPAWN_RANDOM - 1]);
	}
}

static int Respawn_Search(int client, const char[] typed)
{
	CosSearch_Begin(typed);
	CosSearch_Add(0, CosSearch_Fit("Off|None|Remove"));
	CosSearch_AddList(g_sRespawnFreeNames, sizeof(g_sRespawnFreeNames), 1);
	CosSearch_Add(RESPAWN_RANDOM, CosSearch_Fit("Random"));
	CosSearch_AddList(g_sRespawnPlusNames, sizeof(g_sRespawnPlusNames), RESPAWN_RANDOM + 1);
	return Search_Keep(client, SearchKind_Respawn, typed);
}

public Action Command_RespawnEffects(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char typed[SEARCH_TYPED_LEN];
	int count = 0;
	if (Search_MenuArgument(client, typed, sizeof(typed)))
	{
		count = Respawn_Search(client, typed);
		if (count == 0)
		{
			Search_NotFound(client, "respawn effect");
		}
	}
	if (count == 0)
	{
		Respawn_Menu(client, Respawn_WornPage(client));
	}
	else if (count == 1)
	{
		Respawn_Pick(client, Search_Hit(client, 0));
	}
	else
	{
		Respawn_HitMenu(client, 0);
	}
	return Plugin_Handled;
}

/** A Titan+ effect can be chosen without Titan+: the answer says how to get it. */
static void Respawn_AddRow(Menu menu, int client, int row)
{
	char value[RESPAWN_VALUE_LEN], name[RESPAWN_VALUE_LEN], label[128], info[8];
	Respawn_Row(row, value, name);
	int group = row >= RESPAWN_RANDOM ? GROUP_PLUS : GROUP_FREE;
	bool allowed = group == GROUP_FREE || g_Cos[client].plus;
	bool selected = allowed && StrEqual(g_Cos[client].respawn, value);
	RoleMenu_Label(label, sizeof(label), name, group, allowed, selected, TITAN_MENU_WIDTH);
	IntToString(row, info, sizeof(info));
	menu.AddItem(info, label, selected ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
}

void Respawn_Menu(int client, int position)
{
	Menu menu = new Menu(Menu_RespawnEffects);
	Titan_MenuTitle(menu, "Respawn Effects\n \n");
	for (int row = 0; row < RESPAWN_ROWS; row++)
	{
		Respawn_AddRow(menu, client, row);
	}
	menu.ExitBackButton = Search_FromPlus(client);
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

/** Only what the search found. */
static void Respawn_HitMenu(int client, int position)
{
	int count = Search_Count(client, SearchKind_Respawn);
	if (count == 0)
	{
		Respawn_Menu(client, Respawn_WornPage(client));
		return;
	}
	Menu menu = new Menu(Menu_RespawnHits);
	Search_Title(menu, client, "Respawn Effects");
	for (int i = 0; i < count; i++)
	{
		Respawn_AddRow(menu, client, Search_Hit(client, i));
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

public int Menu_RespawnEffects(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommandEx(client, "sm_plus back");
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		Respawn_Pick(client, StringToInt(info));
		Respawn_Menu(client, menu.Selection);
	}
	return 0;
}

public int Menu_RespawnHits(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Respawn_Menu(client, Respawn_WornPage(client));
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		Respawn_Pick(client, StringToInt(info));
		Respawn_HitMenu(client, menu.Selection);
	}
	return 0;
}

/** Save the effect of a row and say what happened. */
static void Respawn_Pick(int client, int row)
{
	char value[RESPAWN_VALUE_LEN], name[RESPAWN_VALUE_LEN];
	Respawn_Row(row, value, name);
	if (row >= RESPAWN_RANDOM && !g_Cos[client].plus)
	{
		RoleMenu_Refuse(client, name, "respawn effect", GROUP_PLUS, g_Cos[client].loaded);
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "respawnEffect");
	payload.SetString("value", value);
	JSONObject patch = new JSONObject();
	patch.SetString("respawnEffect", value);
	bool ok = Cosmetics_Emit(client, payload, "cosmetics", patch);
	delete payload;
	delete patch;
	if (!ok)
	{
		Cosmetics_Reply(client, "Your respawn effect could not be saved right now.");
		return;
	}
	strcopy(g_Cos[client].respawn, sizeof(CosmeticsState::respawn), value);
	if (value[0] == '\0')
	{
		Cosmetics_Reply(client, "Removed respawn effect.");
	}
	else
	{
		Cosmetics_Reply(client, "Updated respawn effect to \"%s\".", name);
	}
	// Seen at once, not at the next respawn (#2029); "Off" takes the shown one away.
	if (IsPlayerAlive(client) && GetClientTeam(client) >= 2 && !Cosmetics_FarmMode())
	{
		Respawn_Create(client, !Respawn_UntilDeath(client));
	}
}

#define RESPAWN_PARTICLE_MAX 64
/** The particle of g_iRespawnEffect: a "Random" one is picked at each spawn (disguise.sp). */
char g_sRespawnShown[MAXPLAYERS + 1][RESPAWN_PARTICLE_MAX];
float g_flRespawnEndsAt[MAXPLAYERS + 1];   // game time, 0.0 is on their death

/** The player keeps their respawn effect until death (setting, #331). */
bool Respawn_UntilDeath(int client)
{
	int value = 0;
	return g_bApi && TitanAPI_GetSetting(client, "respawnEffectUntilDeath", value) && value != 0;
}

void Respawn_OnSpawn(int client)
{
	if (GetClientTeam(client) < 2 || Cosmetics_FarmMode())
	{
		return;
	}
	bool untilDeath = Respawn_UntilDeath(client); // no 10 s limit: a quick respawn would leave a whole life without it
	if (!untilDeath && GetGameTime() < g_flRespawnReadyAt[client])
	{
		return;
	}
	g_flRespawnReadyAt[client] = GetGameTime() + 10.0;
	Respawn_Create(client, !untilDeath);
}

/**
 * Hiding took the effect away: an until-death effect comes back. Asked a frame
 * after a hiding condition ended, when all that ended together are gone.
 */
public void Frame_RespawnBack(int userid)
{
	int client = GetClientOfUserId(userid);
	if (!Cosmetics_IsHuman(client) || !IsPlayerAlive(client) || Titan_IsHidden(client)
		|| GetClientTeam(client) < 2 || Cosmetics_FarmMode() || !Respawn_UntilDeath(client))
	{
		return;
	}
	if (EntRefToEntIndex(g_iRespawnEffect[client]) <= MaxClients)
	{
		Respawn_Create(client, false);
	}
}

static void Respawn_Create(int client, bool timed)
{
	char particle[64];
	if (StrEqual(g_Cos[client].respawn, "Random"))
	{
		strcopy(particle, sizeof(particle), g_sRespawnPlus[GetRandomInt(0, sizeof(g_sRespawnPlus) - 1)]);
	}
	else
	{
		strcopy(particle, sizeof(particle), g_Cos[client].respawn);
	}
	Respawn_Remove(client);
	if (particle[0] == '\0' || Titan_IsHidden(client) || !Titan_CanSpawnEntity())
	{
		return;
	}
	int entity = Respawn_Particle(client, particle);
	if (entity == -1)
	{
		return;
	}
	SDKHook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
	g_iRespawnEffect[client] = EntIndexToEntRef(entity);
	strcopy(g_sRespawnShown[client], sizeof(g_sRespawnShown[]), particle);
	g_flRespawnEndsAt[client] = timed ? GetGameTime() + 7.0 : 0.0;
	if (timed)
	{
		DataPack pack;
		CreateDataTimer(7.0, Timer_RemoveRespawnEffect, pack, TIMER_FLAG_NO_MAPCHANGE);
		pack.WriteCell(GetClientUserId(client));
		pack.WriteCell(g_iRespawnEffect[client]);
	}
}

/** The particle on `client`, who is its owner; -1 when it fails. The caller asked for room and adds the transmit hook. */
int Respawn_Particle(int client, const char[] particle)
{
	int entity = CreateEntityByName("info_particle_system");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		LogError("titan-cosmetics: particle system failed to create (%s)", particle);
		return -1;
	}
	float pos[3];
	GetEntPropVector(client, Prop_Send, "m_vecOrigin", pos);
	DispatchKeyValueVector(entity, "origin", pos);
	DispatchKeyValue(entity, "effect_name", particle);
	AcceptEntityInput(entity, "start");
	DispatchSpawn(entity);
	ActivateEntity(entity);
	SetVariantString("!activator");
	AcceptEntityInput(entity, "SetParent", client, entity, 0);
	SetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity", client);
	Effects_SetFlags(entity);
	return entity;
}

/** The 7 s are up: remove that effect, unless the player switched to until death since. */
public Action Timer_RemoveRespawnEffect(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int ref = pack.ReadCell();
	if (client > 0 && g_iRespawnEffect[client] == ref && !Respawn_UntilDeath(client))
	{
		Respawn_Remove(client);
	}
	return Plugin_Stop;
}

void Respawn_Remove(int client)
{
	int entity = EntRefToEntIndex(g_iRespawnEffect[client]);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		SDKUnhook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
		Titan_EndEffect(entity);
	}
	g_iRespawnEffect[client] = INVALID_ENT_REFERENCE;
}
