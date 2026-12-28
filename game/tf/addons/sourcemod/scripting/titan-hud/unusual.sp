// titan-hud: the effect of an Unusual title (#1449), gravestone (#1722), emote or
// AFK sprite (#1727). Each of them from a chest can come out Unusual;
// the snapshot then has its TF2 effect in `profile.title.unusual`,
// `loadout.slots.buildingtitle.unusual` and `loadout.slots.gravestone.unusual`,
// and it plays around the title over the head (overhead.sp) or over the building
// (building-titles.sp), or at the gravestone (gravestones.sp). titan-effects
// draws the emotes and AFK sprites and knows theirs (TitanEffects_HeadSprite).
// The effects are the game's own particle systems, which
// every player has: nothing is downloaded.
// - One info_particle_system per title, parented like the text, at the middle
//   of its letters; it moves with the title at any player size. How far up or
//   down it goes there is the effect's own (unusual_data.sp, #1725).
// - It comes and goes with the title: hidden with a cloaked or disguised
//   wearer, gone on death, not on a blueprint or a carried building. A disguised
//   Spy has the effect of the title they copy (#1841, disguise.sp).
// - A gravestone has two: one at the stone, one around its message, which only
//   a player who reads the message sees. Both go with the stone.
// - An emote or AFK sprite has its own, next to the title's: a child of the
//   sprite's own entity, so it moves with the sprite and is gone with it.
// - A player who hides particle effects (`hideEffects`: !effects, or the site's
//   settings) sees none. The others see at most UNUSUAL_NEAR of them, the
//   nearest within UNUSUAL_RANGE, so a full server stays smooth.

#define UNUSUAL_RANGE     1200.0
#define UNUSUAL_NEAR      6
#define UNUSUAL_BUILDINGS 64
#define UNUSUAL_STONES    (MAXPLAYERS + 1 + UNUSUAL_BUILDINGS)   // the first gravestone's slot
#define UNUSUAL_SPRITES   (UNUSUAL_STONES + 2 * TITAN_FX_GRAVESTONE_CAP)   // a stone and its message each; then a player's emote or AFK sprite
#define UNUSUAL_SLOTS     (UNUSUAL_SPRITES + MAXPLAYERS + 1)   // a player's own index, buildings, stones, emotes

static int s_iTitleKind[MAXPLAYERS + 1];
static char s_sTitleSystem[MAXPLAYERS + 1][UNUSUAL_SYSTEM_LEN];
static float s_flTitleOffset[MAXPLAYERS + 1];         // Unusual_Offset of it
static int s_iBuildingKind[MAXPLAYERS + 1];
static char s_sBuildingSystem[MAXPLAYERS + 1][UNUSUAL_SYSTEM_LEN];
static int s_iGraveKind[MAXPLAYERS + 1];
static char s_sGraveSystem[MAXPLAYERS + 1][UNUSUAL_SYSTEM_LEN];

static int s_iSprite[MAXPLAYERS + 1] = {INVALID_ENT_REFERENCE, ...};   // what the effect of the emote or AFK sprite is on
static char s_sSpriteSystem[MAXPLAYERS + 1][UNUSUAL_SYSTEM_LEN];

static int s_iEffect[UNUSUAL_SLOTS] = {INVALID_ENT_REFERENCE, ...};
static int s_iBuilding[UNUSUAL_SLOTS] = {INVALID_ENT_REFERENCE, ...};
static float s_flHeight[UNUSUAL_SLOTS];
static float s_vBuildingAt[UNUSUAL_SLOTS][3];         // a building or a gravestone: where it stands
static bool s_bSeen[UNUSUAL_SLOTS][MAXPLAYERS + 1];   // [slot][viewer], each tick
static int s_iSlotOf[TITAN_ENTITY_SLOTS];             // effect entity → its slot, 0 = none

void Unusual_OnMapStart()
{
	LogMessage("Unusual effects: titles and gravestones on, emotes and AFK sprites %s", Unusual_HasSprites() ? "on" : "off (no titan-effects)");
}

static bool Unusual_HasSprites()
{
	return GetFeatureStatus(FeatureType_Native, "TitanEffects_HeadSprite") == FeatureStatus_Available;
}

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
		s_flTitleOffset[client] = Unusual_Offset(s_iTitleKind[client], s_sTitleSystem[client]);
		Unusual_Remove(client);
	}
}

/** BTitle_Load, which then makes the titles over the buildings again. */
void Unusual_LoadBuilding(int client)
{
	Unusual_Read(client, "loadout.slots.buildingtitle.unusual", s_iBuildingKind[client], s_sBuildingSystem[client],
		sizeof(s_sBuildingSystem[]));
}

/** Grave_Load: the effect of the next gravestone. One that stands keeps its own. */
void Unusual_LoadGrave(int client)
{
	Unusual_Read(client, "loadout.slots.gravestone.unusual", s_iGraveKind[client], s_sGraveSystem[client],
		sizeof(s_sGraveSystem[]));
}

void Unusual_ResetClient(int client)
{
	Unusual_Remove(client);
	Unusual_Remove(UNUSUAL_SPRITES + client);
	s_iTitleKind[client] = UNUSUAL_NONE;
	s_sTitleSystem[client][0] = '\0';
	s_iBuildingKind[client] = UNUSUAL_NONE;
	s_sBuildingSystem[client][0] = '\0';
	s_iGraveKind[client] = UNUSUAL_NONE;
	s_sGraveSystem[client][0] = '\0';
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
	Titan_EndEffect(effect);
}

/**
 * `viewer` starts to hide effects: the ones on their screen end, as sparks that never fade would stay there (#4499).
 * Unusual_Tick makes them again for the others; nothing makes the one of a gravestone again, so that one stays.
 */
void Unusual_HideFrom(int viewer)
{
	for (int slot = 1; slot < UNUSUAL_SLOTS; slot++)
	{
		if (s_bSeen[slot][viewer] && (slot < UNUSUAL_STONES || slot >= UNUSUAL_SPRITES))
		{
			Unusual_Remove(slot);
		}
		s_bSeen[slot][viewer] = false;
	}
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
	Unusual_LetHookDecide(effect);
}

/** A particle that plays is always sent, without asking the transmit hook: this makes the game ask (#1841). */
static void Unusual_LetHookDecide(int effect)
{
	int flags = GetEdictFlags(effect);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(effect, flags & ~FL_EDICT_ALWAYS);
	}
}

/** The effect of `client`'s own title, its `system` and `offset`: UNUSUAL_NONE while the Event host role shows instead of it. */
int Unusual_OwnTitle(int client, char[] system, int maxlen, float &offset)
{
	strcopy(system, maxlen, s_sTitleSystem[client]);
	offset = s_flTitleOffset[client];
	return EventHost_Is(client) ? UNUSUAL_NONE : s_iTitleKind[client];
}

/** The effect of the title over `client`, which is up: made when missing, moved with the title. */
static void Unusual_Follow(int client)
{
	char system[UNUSUAL_SYSTEM_LEN];
	float offset;
	int kind = Titan_DisguiseOn(client) ? Disguise_Effect(client, system, sizeof(system), offset)
		: Unusual_OwnTitle(client, system, sizeof(system), offset);
	if (kind == UNUSUAL_NONE)
	{
		Unusual_Remove(client);
		return;
	}
	float height = Unusual_Height(offset, OverheadSize_Height(client), OverheadSize_Text(client));
	int effect = EntRefToEntIndex(s_iEffect[client]);
	if (effect <= MaxClients)
	{
		Unusual_Create(client, client, system, height);
	}
	else if (height != s_flHeight[client])
	{
		float pos[3];
		pos[2] = height; // a parented entity is moved in its parent's space
		TeleportEntity(effect, pos, NULL_VECTOR, NULL_VECTOR);
		s_flHeight[client] = height;
	}
}

/** The effect of `client`'s Unusual emote or AFK sprite, while one is over their head. */
static void Unusual_FollowSprite(int client)
{
	int slot = UNUSUAL_SPRITES + client;
	char spec[96], system[UNUSUAL_SYSTEM_LEN];
	int sprite = TitanEffects_HeadSprite(client, spec, sizeof(spec));
	int kind = sprite == -1 ? UNUSUAL_NONE : Unusual_Parse(spec, system, sizeof(system));
	if (kind == UNUSUAL_NONE)
	{
		Unusual_Remove(slot);
		return;
	}
	if (EntRefToEntIndex(s_iEffect[slot]) > MaxClients && EntRefToEntIndex(s_iSprite[client]) == sprite
		&& StrEqual(system, s_sSpriteSystem[client]))
	{
		return;
	}
	s_iSprite[client] = EntIndexToEntRef(sprite);
	strcopy(s_sSpriteSystem[client], sizeof(s_sSpriteSystem[]), system);
	Unusual_Create(slot, sprite, system, Unusual_Height(Unusual_Offset(kind, system), 0.0, 0.0));
}

/** The slot of `building`, or 0. */
static int Unusual_BuildingSlot(int building)
{
	int ref = EntIndexToEntRef(building);
	for (int slot = MAXPLAYERS + 1; slot < UNUSUAL_STONES; slot++)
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
	for (int slot = MAXPLAYERS + 1; slot < UNUSUAL_STONES; slot++)
	{
		if (EntRefToEntIndex(s_iEffect[slot]) > MaxClients)
		{
			continue;
		}
		Unusual_Create(slot, building, s_sBuildingSystem[owner],
			Unusual_Height(Unusual_Offset(s_iBuildingKind[owner], s_sBuildingSystem[owner]), height, BTITLE_SIZE));
		if (s_iEffect[slot] != INVALID_ENT_REFERENCE)
		{
			s_iBuilding[slot] = EntIndexToEntRef(building);
			GetEntPropVector(building, Prop_Data, "m_vecAbsOrigin", s_vBuildingAt[slot]);
		}
		return;
	}
}

/** BTitle_Sync, while the title stands: its effect again when it could not be made (every slot or entity taken). */
void Unusual_KeepBuilding(int building, int owner, float height)
{
	if (s_iBuildingKind[owner] == UNUSUAL_NONE || !Titan_CanSpawnEntity())
	{
		return;
	}
	int slot = Unusual_BuildingSlot(building);
	if (slot != 0 && EntRefToEntIndex(s_iEffect[slot]) > MaxClients)
	{
		return;
	}
	if (Titan_PrecacheParticle(s_sBuildingSystem[owner]) != INVALID_STRING_INDEX)
	{
		Unusual_AddBuilding(building, owner, height);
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

/** Grave_OnDeath: `owner`'s gravestone `stone` stands; its middle and its message are `middle` and `message` above the ground. */
void Unusual_AddStone(int stone, int entity, int owner, float middle, float message)
{
	Unusual_RemoveStone(stone);
	if (s_iGraveKind[owner] == UNUSUAL_NONE)
	{
		return;
	}
	float offset = Unusual_Offset(s_iGraveKind[owner], s_sGraveSystem[owner]);
	for (int part = 0; part < 2; part++)
	{
		if (!Titan_CanSpawnEntity())
		{
			return;
		}
		int slot = Unusual_StoneSlot(UNUSUAL_STONES, stone, part == 1);
		Unusual_Create(slot, entity, s_sGraveSystem[owner],
			Unusual_Height(offset, part == 1 ? message : middle, 0.0));
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", s_vBuildingAt[slot]);
	}
}

/** Grave_Remove: the stone goes, and its effects with it. */
void Unusual_RemoveStone(int stone)
{
	Unusual_Remove(Unusual_StoneSlot(UNUSUAL_STONES, stone, false));
	Unusual_Remove(Unusual_StoneSlot(UNUSUAL_STONES, stone, true));
}

/**
 * End of Timer_Overhead: the effects of the titles that are up, then which of
 * all effects each player sees. The transmit hook only reads the result.
 */
void Unusual_Tick(const float origin[MAXPLAYERS + 1][3], const bool viewer[MAXPLAYERS + 1])
{
	bool sprites = Unusual_HasSprites();
	for (int owner = 1; owner <= MaxClients; owner++)
	{
		if (g_bOverheadShown[owner])
		{
			Unusual_Follow(owner);
		}
		else
		{
			Unusual_Remove(owner);
		}
		if (sprites && (viewer[owner] || Titan_DisguiseOn(owner)))
		{
			Unusual_FollowSprite(owner);
		}
	}
	int slots[UNUSUAL_SLOTS];
	int count = 0;
	for (int slot = 1; slot < UNUSUAL_SLOTS; slot++)
	{
		int effect = EntRefToEntIndex(s_iEffect[slot]);
		if (effect > MaxClients)
		{
			Unusual_LetHookDecide(effect); // the game may have set it again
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
			else if (slot >= UNUSUAL_SPRITES)
			{
				int owner = slot - UNUSUAL_SPRITES;
				d = GetVectorDistance(origin[owner], origin[v], true);
				if (!OverheadView_Sees(owner, v, d))
				{
					continue;
				}
			}
			else
			{
				if (slot >= UNUSUAL_STONES
					&& !Grave_Sees(v, Unusual_StoneOf(UNUSUAL_STONES, slot), Unusual_IsMessage(UNUSUAL_STONES, slot)))
				{
					continue;
				}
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
	Unusual_LetHookDecide(entity);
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
	int players = 0, buildings = 0, stones = 0, sprites = 0;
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
		else if (slot < UNUSUAL_STONES)
		{
			buildings++;
		}
		else if (slot >= UNUSUAL_SPRITES)
		{
			sprites++;
		}
		else if (!Unusual_IsMessage(UNUSUAL_STONES, slot))
		{
			stones++;
		}
	}
	if (players + buildings + stones + sprites > 0)
	{
		LogMessage("Unusual titles: effects over %d players and %d buildings, at %d gravestones, around %d emotes and AFK sprites",
			players, buildings, stones, sprites);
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
