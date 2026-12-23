// titan-hud: the effect of an Unusual title (#1449). A title or building title
// from a chest can come out Unusual; the snapshot then has its TF2 effect in
// `profile.title.unusual` and `loadout.slots.buildingtitle.unusual`, and it
// plays around the title over the head (overhead.sp) or over the building
// (building-titles.sp). The effects are the game's own particle systems, which
// every player has: nothing is downloaded.
// - One info_particle_system per title, parented like the text, at the middle
//   of its letters; it moves with the title at any player size.
// - It comes and goes with the title: hidden with a cloaked or disguised
//   wearer, gone on death, not on a blueprint or a carried building.
// - A player who hides particle effects (`hideEffects`: !effects, or the site's
//   settings) sees none. The others see at most UNUSUAL_NEAR of them, the
//   nearest within UNUSUAL_RANGE, so a full server stays smooth.

#define UNUSUAL_RANGE     1200.0
#define UNUSUAL_NEAR      6
#define UNUSUAL_BUILDINGS 64
#define UNUSUAL_SLOTS     (MAXPLAYERS + 1 + UNUSUAL_BUILDINGS)   // a player's own index, then buildings

static int s_iTitleKind[MAXPLAYERS + 1];
static char s_sTitleSystem[MAXPLAYERS + 1][UNUSUAL_SYSTEM_LEN];
static int s_iBuildingKind[MAXPLAYERS + 1];
static char s_sBuildingSystem[MAXPLAYERS + 1][UNUSUAL_SYSTEM_LEN];

static int s_iEffect[UNUSUAL_SLOTS] = {INVALID_ENT_REFERENCE, ...};
static int s_iBuilding[UNUSUAL_SLOTS] = {INVALID_ENT_REFERENCE, ...};
static float s_flHeight[UNUSUAL_SLOTS];
static float s_vBuildingAt[UNUSUAL_SLOTS][3];
static bool s_bSeen[UNUSUAL_SLOTS][MAXPLAYERS + 1];   // [slot][viewer], each tick
static int s_iSlotOf[TITAN_ENTITY_SLOTS];             // effect entity → its slot, 0 = none

/** The effect at `path` of `client`'s snapshot; true when it is not the one in `kind` and `system`. */
static bool Unusual_Read(int client, const char[] path, int &kind, char[] system, int maxlen)
{
	char spec[96], name[UNUSUAL_SYSTEM_LEN];
	if (!TitanAPI_GetString(client, path, spec, sizeof(spec)))
	{
		spec[0] = '\0';
	}
	int read = Unusual_Parse(spec, name, sizeof(name));
	if (read == kind && StrEqual(name, system))
	{
		return false;
	}
	kind = read;
	strcopy(system, maxlen, name);
	return true;
}

/** Cache_Profile: the worn title's effect. A changed one is made again on the next tick. */
void Unusual_LoadTitle(int client)
{
	if (Unusual_Read(client, "profile.title.unusual", s_iTitleKind[client], s_sTitleSystem[client], sizeof(s_sTitleSystem[])))
	{
		Unusual_Remove(client);
	}
}

/** BTitle_Load, which then makes the titles over the buildings again. */
void Unusual_LoadBuilding(int client)
{
	Unusual_Read(client, "loadout.slots.buildingtitle.unusual", s_iBuildingKind[client], s_sBuildingSystem[client],
		sizeof(s_sBuildingSystem[]));
}

void Unusual_ResetClient(int client)
{
	Unusual_Remove(client);
	s_iTitleKind[client] = UNUSUAL_NONE;
	s_sTitleSystem[client][0] = '\0';
	s_iBuildingKind[client] = UNUSUAL_NONE;
	s_sBuildingSystem[client][0] = '\0';
	for (int slot = 0; slot < UNUSUAL_SLOTS; slot++)
	{
		s_bSeen[slot][client] = false;
	}
}

/** Take away the effect of `slot`: a player's index, or a building's slot. */
void Unusual_Remove(int slot)
{
	int effect = EntRefToEntIndex(s_iEffect[slot]);
	s_iEffect[slot] = INVALID_ENT_REFERENCE;
	s_iBuilding[slot] = INVALID_ENT_REFERENCE;
	if (effect <= MaxClients)
	{
		return;
	}
	if (Titan_EntSlot(effect))
	{
		s_iSlotOf[effect] = 0;
	}
	RemoveEntity(effect);
}

/** The effect `system` in `slot`, `height` above `parent` and parented to it. */
static void Unusual_Create(int slot, int parent, const char[] system, float height)
{
	Unusual_Remove(slot);
	for (int viewer = 0; viewer <= MaxClients; viewer++)
	{
		s_bSeen[slot][viewer] = false;
	}
	if (Titan_PrecacheParticle(system) == INVALID_STRING_INDEX)
	{
		return;
	}
	float pos[3];
	GetEntPropVector(parent, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += height;
	int effect = Titan_CreateParticleAt(system, pos);
	if (effect == -1)
	{
		return;
	}
	if (!Titan_EntSlot(effect))
	{
		RemoveEntity(effect);
		return;
	}
	Titan_SetParent(parent, effect);
	s_iSlotOf[effect] = slot;
	s_iEffect[slot] = EntIndexToEntRef(effect);
	s_flHeight[slot] = height;
	SDKHook(effect, SDKHook_SetTransmit, Unusual_Transmit);
}

/** The effect of `client`'s title, which is up: made when missing, moved with the title. */
static void Unusual_Follow(int client)
{
	if (s_iTitleKind[client] == UNUSUAL_NONE || EventHost_Is(client)) // the role shows instead of the title
	{
		Unusual_Remove(client);
		return;
	}
	float height = Unusual_Height(s_iTitleKind[client], OverheadSize_Height(client), OverheadSize_Text(client));
	int effect = EntRefToEntIndex(s_iEffect[client]);
	if (effect <= MaxClients)
	{
		Unusual_Create(client, client, s_sTitleSystem[client], height);
	}
	else if (height != s_flHeight[client])
	{
		float pos[3];
		pos[2] = height; // a parented entity is moved in its parent's space
		TeleportEntity(effect, pos, NULL_VECTOR, NULL_VECTOR);
		s_flHeight[client] = height;
	}
}

/** The slot of `building`, or 0. */
static int Unusual_BuildingSlot(int building)
{
	int ref = EntIndexToEntRef(building);
	for (int slot = MAXPLAYERS + 1; slot < UNUSUAL_SLOTS; slot++)
	{
		if (s_iBuilding[slot] == ref)
		{
			return slot;
		}
	}
	return 0;
}

/** BTitle_Sync: a title of `owner` was put `height` above `building`. */
void Unusual_AddBuilding(int building, int owner, float height)
{
	Unusual_RemoveBuilding(building);
	if (s_iBuildingKind[owner] == UNUSUAL_NONE)
	{
		return;
	}
	for (int slot = MAXPLAYERS + 1; slot < UNUSUAL_SLOTS; slot++)
	{
		if (EntRefToEntIndex(s_iEffect[slot]) > MaxClients)
		{
			continue;
		}
		Unusual_Create(slot, building, s_sBuildingSystem[owner],
			Unusual_Height(s_iBuildingKind[owner], height, BTITLE_SIZE));
		if (s_iEffect[slot] != INVALID_ENT_REFERENCE)
		{
			s_iBuilding[slot] = EntIndexToEntRef(building);
			GetEntPropVector(building, Prop_Data, "m_vecAbsOrigin", s_vBuildingAt[slot]);
		}
		return;
	}
}

/** BTitle_Remove: the title of `building` goes. */
void Unusual_RemoveBuilding(int building)
{
	int slot = IsValidEntity(building) ? Unusual_BuildingSlot(building) : 0;
	if (slot != 0)
	{
		Unusual_Remove(slot);
	}
}

/**
 * End of Timer_Overhead: the effects of the titles that are up, then which of
 * them each player sees. The transmit hook only reads the result.
 */
void Unusual_Tick(const float origin[MAXPLAYERS + 1][3], const bool viewer[MAXPLAYERS + 1])
{
	for (int owner = 1; owner <= MaxClients; owner++)
	{
		if (g_bOverheadShown[owner])
		{
			Unusual_Follow(owner);
		}
	}
	int slots[UNUSUAL_SLOTS];
	int count = 0;
	for (int slot = 1; slot < UNUSUAL_SLOTS; slot++)
	{
		if (EntRefToEntIndex(s_iEffect[slot]) > MaxClients)
		{
			slots[count++] = slot;
		}
	}
	if (count == 0)
	{
		return;
	}
	float distance[UNUSUAL_SLOTS];
	bool shown[UNUSUAL_SLOTS];
	for (int v = 1; v <= MaxClients; v++)
	{
		bool sees = viewer[v] && !g_Cache[v].hideEffects;
		for (int i = 0; i < count; i++)
		{
			int slot = slots[i];
			shown[i] = s_bSeen[slot][v];
			distance[i] = -1.0;
			if (!sees)
			{
				continue;
			}
			float d;
			if (slot <= MaxClients)
			{
				if (!g_bOverheadShown[slot] || !g_bOverheadNear[slot][v])
				{
					continue;
				}
				d = GetVectorDistance(origin[slot], origin[v], true);
			}
			else
			{
				d = GetVectorDistance(s_vBuildingAt[slot], origin[v], true);
			}
			if (d <= UNUSUAL_RANGE * UNUSUAL_RANGE)
			{
				distance[i] = d;
			}
		}
		Unusual_Nearest(distance, shown, count, UNUSUAL_NEAR);
		for (int i = 0; i < count; i++)
		{
			s_bSeen[slots[i]][v] = shown[i];
		}
	}
}

public Action Unusual_Transmit(int entity, int viewer)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
	if (viewer < 1 || viewer > MaxClients || !Titan_EntSlot(entity))
	{
		return Plugin_Handled;
	}
	int slot = s_iSlotOf[entity];
	return slot > 0 && s_bSeen[slot][viewer] ? Plugin_Continue : Plugin_Handled;
}

/** Once a minute with the title lines: how many effects play. */
void Unusual_Log()
{
	int players = 0, buildings = 0;
	for (int slot = 1; slot < UNUSUAL_SLOTS; slot++)
	{
		if (EntRefToEntIndex(s_iEffect[slot]) <= MaxClients)
		{
			continue;
		}
		if (slot <= MAXPLAYERS)
		{
			players++;
		}
		else
		{
			buildings++;
		}
	}
	if (players + buildings > 0)
	{
		LogMessage("Unusual titles: effects over %d players and %d buildings", players, buildings);
	}
}

/** Plugin unload or reload: no effect left behind without its hook. */
void Unusual_RemoveAll()
{
	for (int slot = 0; slot < UNUSUAL_SLOTS; slot++)
	{
		Unusual_Remove(slot);
	}
}
