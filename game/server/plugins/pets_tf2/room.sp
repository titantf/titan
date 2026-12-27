// pets_tf2: free edicts (#909). A pet and its mood particle are cosmetic, so they only spawn while the server
// has plenty of free edicts, and pets that are out are removed quietly when the free edicts run low. MvM keeps
// far more back: every robot, its weapons, wearables and projectiles need an edict, and a pet must never be the
// reason a robot does not spawn. Spawning needs more room than removal starts at, so pets do not flap.

#define PET_RESERVE      TITAN_ENTITY_RESERVE // free edicts a pet leaves (400 of 2048)
#define PET_RESERVE_MVM  700
#define PET_REMOVE       300 // pets that are out are removed at or below this many free edicts
#define PET_REMOVE_MVM   550

bool g_MvM;
bool g_RoomLogged;
int g_FreeTick = -1;
int g_Free;

/** Called from OnMapStart: forget the last map's count and log line. */
void Room_MapStart()
{
	g_FreeTick = -1;
	g_RoomLogged = false;
}

/** Called from OnConfigsExecuted (also on a late load), when the game rules exist. */
void Room_ConfigsExecuted()
{
	g_MvM = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** Free edicts, counting recently freed ones as used. Counted once per tick (it walks every edict). */
int FreeEdicts()
{
	int tick = GetGameTickCount();
	if (tick != g_FreeTick)
	{
		g_FreeTick = tick;
		g_Free = GetMaxEntities() - Titan_GetEntityCount() - Titan_LockedEdicts();
	}
	return g_Free;
}

/** A pet entity was created this tick: keep the cached count right for the next pet. */
void UsedEdict()
{
	g_Free--;
}

/** There is room for one more pet entity; logs once per map when there is not. */
bool PetRoom()
{
	int room = FreeEdicts();
	if (room > (g_MvM ? PET_RESERVE_MVM : PET_RESERVE))
		return true;
	NoRoom(room);
	return false;
}

/** The free edicts are low enough that pets that are out should go. */
bool PetsMustGo()
{
	return FreeEdicts() <= (g_MvM ? PET_REMOVE_MVM : PET_REMOVE);
}

/** The single log line (once per map) for pets held back or removed for want of edicts. */
void NoRoom(int room)
{
	if (g_RoomLogged)
		return;
	g_RoomLogged = true;
	LogMessage("pets_tf2: %d edicts free (%s keeps %d), pets wait and are removed at %d; logged once per map (#909)",
		room, g_MvM ? "MvM" : "this map", g_MvM ? PET_RESERVE_MVM : PET_RESERVE, g_MvM ? PET_REMOVE_MVM : PET_REMOVE);
}

/** User id of the owner whose pet went for want of edicts or with a Dead Ringer: it comes back without its puff, sound and hello. */
int g_PetTaken[MAXPLAYERS + 1];

bool Room_WasTaken(int client)
{
	return g_PetTaken[client] == GetClientUserId(client);
}

/** The pet of a connected player is only away for a while (Room_WasTaken). */
void Room_Away(int client)
{
	g_PetTaken[client] = GetClientUserId(client);
}

/** Every few seconds: removes all pets while edicts are low. */
void RemovePetsIfLow()
{
	Acts_DropIfLow();
	bool out = false;
	for (int i = 1; i <= MaxClients && !out; i++)
		out = g_PetRef[i] != INVALID_ENT_REFERENCE;
	if (!out || !PetsMustGo())
		return;
	NoRoom(FreeEdicts());
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_PetRef[i] == INVALID_ENT_REFERENCE)
			continue;
		KillPet(i, false);
		g_PetTaken[i] = IsClientConnected(i) ? GetClientUserId(i) : 0;
	}
}
