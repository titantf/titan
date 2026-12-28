// buildinghats: the hats a player has equipped for their buildings (titantf/titan#1998), up to three on each other.
// They are items: what is in the Building Hat slots (loadout.slots.buildinghat1 to 3, titan-api). The same set is on
// every sentry, dispenser and teleporter of the player, instead of the free random hat, which a player without any
// keeps. The hats are those of titan/minihats.inc, also on pets (pets_tf2/hats.sp).
// - Set_Check does it all: it makes a building what it should be. It runs for every building twice a second, and at
//   once when something happens to one. A building whose level or model changed is dressed again on its next turn.
// - Looks only: a hat is no part of its building and nothing hits it. It hides while the building is carried.
// - One Engineer can have four buildings, so 24 entities. While edicts are short the effects go first, then the hats
//   on the lowest one, then that one (#909); a building never waits for a hat.
// - Where they stand is in stands.sp, who is sent them in sight.sp.
// One line for each player and change: "[buildinghats] hats: <player>, 3 hats on a level 2 sentry (...), 1 with an effect".

#define SET_EVERY       0.5    // seconds
#define SET_MOST        128    // buildings on a server
#define SET_AFTER       2.0    // after an upgrade began, as the free hat
#define SET_RESERVE     TITAN_ENTITY_RESERVE // free edicts that hats leave
#define SET_RESERVE_MVM 700    // every robot needs some
#define SET_REMOVE      300    // hats that are out go at this many
#define SET_REMOVE_MVM  550
#define SET_ROOM_EXTRA  100    // the second and third hat leave this many more
#define SET_ROOM_SHINE  150    // and an effect

// Per building and slot: [building * MINIHAT_LIMIT + n]
int g_SetHat[MAX_BUILDINGS * MINIHAT_LIMIT] = {INVALID_ENT_REFERENCE, ...};
int g_SetShine[MAX_BUILDINGS * MINIHAT_LIMIT] = {INVALID_ENT_REFERENCE, ...};
static int s_Building[MAX_BUILDINGS];  // the reference of the building that this index was
static bool s_Set[MAX_BUILDINGS];      // it has a set, so no free hat
static bool s_Hidden[MAX_BUILDINGS];
static int s_Look[MAX_BUILDINGS];      // its model and level when last seen
static float s_Wait[MAX_BUILDINGS];    // no hats before this time

// Per player and slot: [client * MINIHAT_LIMIT + n]
static MiniHatWorn s_Worn[(MAXPLAYERS + 1) * MINIHAT_LIMIT];
static bool s_Told[MAXPLAYERS + 1];
static bool s_Api;
static bool s_MvM;
static int s_FreeTick = -1;
static int s_Free;

/** OnPluginStart. */
void Set_Init()
{
	CreateTimer(SET_EVERY, Timer_Sets, _, TIMER_REPEAT);
}

public void OnMapStart()
{
	MiniHat_Precache();
	s_FreeTick = -1;
	for (int building = 0; building < MAX_BUILDINGS; building++)
	{
		Forget(building);
		s_Building[building] = 0;
	}
}

/** OnConfigsExecuted: the game rules exist. */
void Set_MapReady()
{
	s_MvM = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	LogMessage("[buildinghats] ready: %s", s_MvM ? "equipped hats only (Mann vs. Machine)" : "equipped hats, or a random one");
}

/** Mann vs. Machine: no random hats, on the buildings of robots neither. Asked each time, as a plugin can start the mode later. */
bool Set_OnlyOwn()
{
	s_MvM = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
	return s_MvM;
}

public void OnPluginEnd()
{
	for (int building = 0; building < MAX_BUILDINGS; building++)
	{
		if (s_Set[building])
		{
			Strip(building);
		}
	}
	Titan_EndEffectsNow();
}

public void OnAllPluginsLoaded()
{
	s_Api = LibraryExists(TITAN_API_LIBRARY);
	for (int client = 1; client <= MaxClients && s_Api; client++)
	{
		if (IsClientInGame(client))
		{
			ReadPlayer(client);
		}
	}
}

public void OnLibraryAdded(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		s_Api = true;
	}
}

public void OnLibraryRemoved(const char[] name)
{
	if (StrEqual(name, TITAN_API_LIBRARY))
	{
		s_Api = false;
	}
}

public void TitanAPI_OnPlayerLoaded(int client, bool fromCache)
{
	ReadPlayer(client);
}

public void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section)
{
	if (StrEqual(section, "loadout") || StrEqual(section, "settings"))
	{
		ReadPlayer(client);
	}
}

public void OnClientDisconnect(int client)
{
	MiniHatWorn none;
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		s_Worn[client * MINIHAT_LIMIT + n] = none;
	}
	s_Told[client] = false;
	Sight_Set(client, false, false);
}

/** What the player wears on their buildings and wants to see. New hats are on all of them at once. */
static void ReadPlayer(int client)
{
	if (!s_Api || !IsClientInGame(client) || IsFakeClient(client) || !TitanAPI_IsPlayerLoaded(client))
	{
		return;
	}
	int hides;
	Sight_Set(client, Titan_IsLowPerformance(client), TitanAPI_GetSetting(client, "hideEffects", hides) && hides != 0);
	bool changed = false;
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		changed = MiniHat_Read(client, "buildinghat", n + 1, s_Worn[client * MINIHAT_LIMIT + n]) || changed;
	}
	if (!changed)
	{
		return;
	}
	s_Told[client] = false;
	int building = -1;
	while ((building = FindEntityByClassname(building, "obj_*")) != -1)
	{
		if (Set_Kind(building) != Hat_None && GetBuilder(building) == client)
		{
			Strip(building);
			Set_Check(building);
		}
	}
}

/** The kind of a building that can wear a set: those with a free hat, and teleporters. */
HatKind Set_Kind(int entity)
{
	HatKind kind = GetHatKind(entity);
	char classname[32];
	if (kind == Hat_None && entity > MaxClients && entity < MAX_BUILDINGS && IsValidEntity(entity)
		&& GetEntityClassname(entity, classname, sizeof(classname)) && StrEqual(classname, "obj_teleporter"))
	{
		return Hat_Teleporter;
	}
	return kind;
}

/** Whether the buildings of `builder` (in game) wear their set, so none of them gets a free hat. */
bool Set_Wanted(int builder)
{
	if (!g_bCvarEnabled || !g_bWantsTheH[builder] || !CheckCommandAccess(builder, "sm_buildinghats_access", 0))
	{
		return false;
	}
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		if (s_Worn[builder * MINIHAT_LIMIT + n].hat != 0)
		{
			return true;
		}
	}
	return false;
}

/** Something happened to the building: its hats in the next frame, when the game is done with it. */
void Set_Soon(int building)
{
	if (Set_Kind(building) != Hat_None)
	{
		RequestFrame(Frame_Check, EntIndexToEntRef(building));
	}
}

public void Frame_Check(int ref)
{
	int building = EntRefToEntIndex(ref);
	if (building > MaxClients)
	{
		Set_Check(building);
	}
}

/** An upgrade began: the building is dressed again when it is over. */
void Set_Upgraded(int building)
{
	if (Set_Kind(building) != Hat_None)
	{
		Strip(building);
		s_Wait[building] = GetGameTime() + SET_AFTER;
	}
}

/** Puts on a building what it should wear now, and takes off the rest. */
void Set_Check(int building)
{
	HatKind kind = Set_Kind(building);
	if (kind == Hat_None)
	{
		return;
	}
	int ref = EntIndexToEntRef(building);
	bool first = s_Building[building] != ref;
	if (first) // the last building with this index is gone, and its hats with it
	{
		Forget(building);
		s_Building[building] = ref;
	}
	int builder = GetBuilder(building);
	if (builder == 0 || !Set_Wanted(builder))
	{
		if (s_Set[building])
		{
			Strip(building);
			s_Set[building] = false;
			if (builder != 0 && kind != Hat_Teleporter && g_bCvarEnabled && g_bWantsTheH[builder])
			{
				CreateTimer(0.1, Timer_ReHat, ref); // the free one again
			}
		}
		return;
	}
	if (!s_Set[building])
	{
		s_Set[building] = true;
		KillHat(building);
		KillParticle(building);
	}
	if (GetEntProp(building, Prop_Send, "m_bPlacing") != 0 || GetEntProp(building, Prop_Send, "m_bCarried") != 0)
	{
		Show(building, false);
		return;
	}
	Show(building, true);
	int level = GetEntProp(building, Prop_Send, "m_iUpgradeLevel");
	int look = GetEntProp(building, Prop_Send, "m_nModelIndex") * 4 + level;
	if (look != s_Look[building])
	{
		s_Look[building] = look;
		if (!first)
		{
			Strip(building); // and on again when this is still its model at its next turn
			return;
		}
	}
	if (GetGameTime() >= s_Wait[building])
	{
		Dress(building, builder, kind, level);
	}
}

/** Makes the hats and effects that are missing, while the server has room. */
static void Dress(int building, int builder, HatKind kind, int level)
{
	SetStand stand;
	Stand_Find(kind, level, stand);
	if (LookupEntityAttachment(building, stand.attachment) <= 0)
	{
		return;
	}
	float scale = GetEntPropFloat(building, Prop_Send, "m_flModelScale"); // a mini sentry is smaller
	int reserve = s_MvM ? SET_RESERVE_MVM : SET_RESERVE, out = 0, shining = 0;
	float top, at[3], angles[3];
	angles[1] = stand.turn;
	for (int i = 0; i < 3; i++)
	{
		at[i] = stand.at[i] * scale;
	}
	char names[96];
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		int slot = building * MINIHAT_LIMIT + n, worn = builder * MINIHAT_LIMIT + n, row = s_Worn[worn].hat - 1;
		if (row < 0)
		{
			continue;
		}
		float size, origin[3];
		MiniHat_Place(row, stand.width * scale, top, size, origin);
		int hat = MiniHat_Entity(g_SetHat[slot]);
		if (hat == -1)
		{
			hat = Free() > reserve + (out == 0 ? 0 : SET_ROOM_EXTRA)
				? MiniHat_Make(row, size, GetEntProp(building, Prop_Send, "m_iTeamNum") == 3, "titan_building_hat") : -1;
			if (hat == -1)
			{
				break;
			}
			s_Free--;
			float pos[3];
			MiniHat_Turn(at, angles, origin, pos);
			MiniHat_Put(hat, building, stand.attachment, pos, angles);
			g_SetHat[slot] = EntIndexToEntRef(hat);
			Sight_Hook(hat, false);
		}
		if (s_Worn[worn].unusual != UNUSUAL_NONE && MiniHat_Entity(g_SetShine[slot]) == -1 && Free() > reserve + SET_ROOM_SHINE)
		{
			Shine(building, slot, hat, size, s_Worn[worn]);
		}
		if (MiniHat_Entity(g_SetShine[slot]) != -1)
		{
			shining++;
		}
		char slug[24];
		MiniHat_Slug(row, slug, sizeof(slug));
		Format(names, sizeof(names), "%s%s%s", names, out == 0 ? "" : ", ", slug);
		out++;
	}
	if (out == 0 || s_Told[builder])
	{
		return;
	}
	s_Told[builder] = true;
	LogMessage("[buildinghats] hats: %N, %d hat%s on a level %d %s (%s), %d with an effect", builder, out, out == 1 ? "" : "s",
		level, kind == Hat_Sentry ? "sentry" : (kind == Hat_Dispenser ? "dispenser" : "teleporter"), names, shining);
}

static void Shine(int building, int slot, int hat, float size, MiniHatWorn worn)
{
	int effect = MiniHat_Shine(hat, size, worn, -1000.0); // no hat of a building is near the floor
	if (effect == -1)
	{
		return;
	}
	s_Free--;
	if (!Sight_Effect(building, effect))
	{
		RemoveEntity(effect);
		return;
	}
	g_SetShine[slot] = EntIndexToEntRef(effect);
}

static void Show(int building, bool show)
{
	if (s_Hidden[building] != show)
	{
		return;
	}
	s_Hidden[building] = !show;
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		MiniHat_Show(g_SetHat[building * MINIHAT_LIMIT + n], g_SetShine[building * MINIHAT_LIMIT + n], show);
	}
}

/** Takes the hats of a set off. */
static void Strip(int building)
{
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		MiniHat_Dim(g_SetShine[building * MINIHAT_LIMIT + n]);
		MiniHat_Remove(g_SetHat[building * MINIHAT_LIMIT + n]);
	}
	s_Hidden[building] = false; // new ones are drawn
}

static void Forget(int building)
{
	for (int n = 0; n < MINIHAT_LIMIT; n++)
	{
		g_SetShine[building * MINIHAT_LIMIT + n] = INVALID_ENT_REFERENCE;
		g_SetHat[building * MINIHAT_LIMIT + n] = INVALID_ENT_REFERENCE;
	}
	s_Set[building] = false;
	s_Hidden[building] = false;
	s_Look[building] = 0;
	s_Wait[building] = 0.0;
}

/** Whether the building wears a set. */
bool Set_Has(int building)
{
	return s_Set[building] && s_Building[building] == EntIndexToEntRef(building);
}

/** Free edicts, counting recently freed ones as used; counted once a tick. */
static int Free()
{
	int tick = GetGameTickCount();
	if (tick != s_FreeTick)
	{
		s_FreeTick = tick;
		s_Free = GetMaxEntities() - Titan_GetEntityCount() - Titan_LockedEdicts();
	}
	return s_Free;
}

public Action Timer_Sets(Handle timer)
{
	int buildings[SET_MOST], count = 0, building = -1;
	while (count < sizeof(buildings) && (building = FindEntityByClassname(building, "obj_*")) != -1)
	{
		if (Set_Kind(building) != Hat_None)
		{
			buildings[count++] = building;
		}
	}
	bool any = false;
	for (int i = 0; i < count; i++)
	{
		Set_Check(buildings[i]);
		any = any || s_Set[buildings[i]];
	}
	if (any)
	{
		DropIfLow(buildings, count);
		Sight_See();
	}
	return Plugin_Continue;
}

/** While edicts are short the effects go first, then all but the lowest hat, then that one. */
static void DropIfLow(const int[] buildings, int count)
{
	int room = Free() - (s_MvM ? SET_REMOVE_MVM : SET_REMOVE);
	if (room > SET_ROOM_SHINE)
	{
		return;
	}
	for (int i = 0; i < count; i++)
	{
		int kept = room <= 0 ? 0 : (room <= SET_ROOM_EXTRA ? 1 : MINIHAT_LIMIT);
		for (int n = 0; n < MINIHAT_LIMIT; n++)
		{
			int slot = buildings[i] * MINIHAT_LIMIT + n;
			MiniHat_Remove(g_SetShine[slot]);
			if (MiniHat_Entity(g_SetHat[slot]) != -1 && --kept < 0)
			{
				MiniHat_Remove(g_SetHat[slot]);
			}
		}
	}
}
