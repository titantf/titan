// Searchable containers: trash bags (#339) and cardboard boxes (#179, the prop of
// the Box Trot taunt). They come one at a time at random spots of the map while
// enough people play; searching one with [RELOAD] reports economy.loot with the
// container as kind and source, and the server rolls what was in it. Built like
// a supply chest: a physics carrier, the model with its shot boxes and a glow.
// Few are alive at once (cvars), none is made while the server is short of
// entities, and all go at round end, map end and unload.

#define CONTAINER_SOUND "ui/item_gift_wrap_unwrap.wav"
#define CONTAINER_SOUND_DONE "ui/item_gift_wrap_use.wav"

/** The economy.loot kind of each container. */
static const char s_sContainerKind[CONTAINER_COUNT][] = { "trashBag", "cardboardBox" };
static const char s_sContainerLabel[CONTAINER_COUNT][] = { "trash bag", "cardboard box" };
static const char s_sContainerPanel[CONTAINER_COUNT][] = { "TRASH BAG", "CARDBOARD BOX" };
static const int s_iContainerSource[CONTAINER_COUNT] = { SOURCE_TRASHBAG, SOURCE_CARDBOARDBOX };
static const float s_flContainerSeconds[CONTAINER_COUNT] = { 3.0, 4.0 };
static const int s_iContainerSkins[CONTAINER_COUNT] = { 1, 2 }; // the box: RED and BLU tape

static ConVar s_cvContainerChance[CONTAINER_COUNT];
static ConVar s_cvContainerInterval[CONTAINER_COUNT];
static ConVar s_cvContainerMax[CONTAINER_COUNT];
static float s_flContainerWaited[CONTAINER_COUNT];

void Containers_Init()
{
	s_cvContainerChance[CONTAINER_TRASHBAG] = CreateConVar("titan_supply_trashbag_chance", "50",
		"Chance in percent that a trash bag to search appears each time its interval is over; 0 turns them off", _, true, 0.0, true, 100.0);
	s_cvContainerInterval[CONTAINER_TRASHBAG] = CreateConVar("titan_supply_trashbag_interval", "300",
		"Seconds of play with 6 or more players between two chances for a trash bag", _, true, 30.0);
	s_cvContainerMax[CONTAINER_TRASHBAG] = CreateConVar("titan_supply_trashbag_max", "2",
		"Most trash bags on the map at once; 0 turns them off", _, true, 0.0, true, 8.0);
	s_cvContainerChance[CONTAINER_CARDBOARDBOX] = CreateConVar("titan_supply_cardboardbox_chance", "35",
		"Chance in percent that a cardboard box to search appears each time its interval is over; 0 turns them off", _, true, 0.0, true, 100.0);
	s_cvContainerInterval[CONTAINER_CARDBOARDBOX] = CreateConVar("titan_supply_cardboardbox_interval", "600",
		"Seconds of play with 6 or more players between two chances for a cardboard box", _, true, 30.0);
	s_cvContainerMax[CONTAINER_CARDBOARDBOX] = CreateConVar("titan_supply_cardboardbox_max", "1",
		"Most cardboard boxes on the map at once; 0 turns them off", _, true, 0.0, true, 8.0);
}

void Containers_Precache()
{
	for (int i = 0; i < CONTAINER_COUNT; i++)
	{
		PrecacheModel(g_Container[i].model);
	}
	PrecacheModel(MDL_SUPPLY_CARRIER);
	PrecacheSound(CONTAINER_SOUND);
	PrecacheSound(CONTAINER_SOUND_DONE);
}

void Containers_Schedule()
{
	for (int i = 0; i < CONTAINER_COUNT; i++)
	{
		s_flContainerWaited[i] = 0.0;
	}
}

/** Only time with a running round and enough players counts. */
void Containers_Wait(float seconds)
{
	if (Util_IsFarmMode() || Util_IsDodgeball() || !Util_IsRoundActive() || Titan_CountPlayers() < MINPLAYERS_SPECIALSPAWN)
	{
		return;
	}
	for (int i = 0; i < CONTAINER_COUNT; i++)
	{
		s_flContainerWaited[i] += seconds;
		if (s_flContainerWaited[i] < s_cvContainerInterval[i].FloatValue)
		{
			continue;
		}
		s_flContainerWaited[i] = 0.0;
		float spot[3];
		if (Container_Comes(GetRandomInt(1, 100), s_cvContainerChance[i].IntValue, Containers_Alive(i), s_cvContainerMax[i].IntValue)
			&& Containers_PickSpot(spot) && Container_Create(i, spot))
		{
			LogMessage("Container: a %s at %.0f %.0f %.0f", s_sContainerLabel[i], spot[0], spot[1], spot[2]);
		}
	}
}

static int Containers_Alive(int type)
{
	int alive;
	for (int i = MaxClients + 1; i < TITAN_ENTITY_SLOTS; i++)
	{
		if (g_iContainerParent[i] != INVALID_ENT_REFERENCE && g_iContainerType[i] == type
			&& EntRefToEntIndex(g_iContainerParent[i]) > 0)
		{
			alive++;
		}
	}
	return alive;
}

/** A fresh random spot from the finder (spots.sp), away from players, spawn rooms and objectives. */
static bool Containers_PickSpot(float out[3])
{
	TitanSpotOptions opt;
	opt.Init();
	opt.remember = false;
	float spots[TITAN_SPOTS_MAX][3];
	TitanSpotSource sources[TITAN_SPOTS_MAX];
	if (TitanSpots_Find(spots, sources, opt) < 1 || !Util_IsSpot(spots[0]))
	{
		return false;
	}
	out = spots[0];
	return true;
}

bool Container_Create(int type, const float origin[3])
{
	if (!Titan_CanSpawnEntity())
	{
		return false;
	}
	float pos[3], ang[3];
	ang[1] = Supply_RandomYaw();
	char name[64];
	int parent = Supply_CreateCarrier("prop_physics_multiplayer", "RareSpawn_Container", origin, ang, name, sizeof(name));
	if (parent == -1)
	{
		return false;
	}
	int skin = GetRandomInt(0, s_iContainerSkins[type] - 1);
	int container = Supply_CreateVisible(parent, g_Container[type], g_Container[type].model, "RareSpawn_Container", ang, pos, skin);
	if (container == -1)
	{
		AcceptEntityInput(parent, "Kill");
		return false;
	}
	g_iContainerParent[container] = EntIndexToEntRef(parent);
	g_iContainerType[container] = type;
	SDKHook(parent, SDKHook_VPhysicsUpdatePost, Hook_ContainerLanded);
	Util_KeepUpright(parent, name, pos, ang);
	Util_WatchFall(parent, true);
	SetEntPropEnt(parent, Prop_Send, "m_hEffectEntity", container);
	Titan_SetParent(parent, container);
	Outline_Create(container, pos, Hook_LootOutline);
	CreateTimer(DESPAWNTIME_CONTAINER, Timer_ContainerDespawn, EntIndexToEntRef(container), TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

public void Hook_ContainerLanded(int parent)
{
	if (!Util_HasLanded(parent))
	{
		return;
	}
	SDKUnhook(parent, SDKHook_VPhysicsUpdatePost, Hook_ContainerLanded);
	int container = GetEntPropEnt(parent, Prop_Send, "m_hEffectEntity");
	if (Titan_EntSlot(container) && g_iContainerParent[container] != INVALID_ENT_REFERENCE)
	{
		Util_UnstickPlayers(s_sContainerLabel[g_iContainerType[container]]);
	}
}

public Action Timer_ContainerDespawn(Handle timer, int ref)
{
	int container = EntRefToEntIndex(ref);
	if (container > 0)
	{
		Container_Remove(container);
	}
	return Plugin_Stop;
}

static void Container_Remove(int container)
{
	int parent = EntRefToEntIndex(g_iContainerParent[container]);
	g_iContainerParent[container] = INVALID_ENT_REFERENCE;
	if (parent > 0)
	{
		AcceptEntityInput(parent, "KillHierarchy");
	}
}

/** Round end: gone before the round restart takes their physics props (#1042). */
void Containers_RemoveAll()
{
	for (int i = MaxClients + 1; i < TITAN_ENTITY_SLOTS; i++)
	{
		if (g_iContainerParent[i] != INVALID_ENT_REFERENCE)
		{
			Container_Remove(i);
		}
	}
}

/** Seconds to search the container `target`. */
float Container_LootSeconds(int target)
{
	return s_flContainerSeconds[g_iContainerType[target]];
}

/** "TRASH BAG" or "CARDBOARD BOX", for the search line. */
void Container_Name(int target, char[] out, int maxlen)
{
	strcopy(out, maxlen, s_sContainerPanel[g_iContainerType[target]]);
}

void Container_PanelText(int target, char[] text, int maxlen)
{
	Format(text, maxlen, "Hold [RELOAD] to Search %s\n \n", s_sContainerPanel[g_iContainerType[target]]);
}

void Container_Collect(int client, int pickup)
{
	if (g_iContainerParent[pickup] == INVALID_ENT_REFERENCE)
	{
		return; // somebody else was done with it in the same frame
	}
	int type = g_iContainerType[pickup];
	float pos[3];
	GetEntPropVector(pickup, Prop_Data, "m_vecAbsOrigin", pos);
	pos[2] += 25.0;
	if (Titan_CanSpawnEntity())
	{
		Titan_CreateParticleAt("bday_confetti", pos, 3.0);
	}
	Container_Remove(pickup);
	Util_StopSound(client, CONTAINER_SOUND);
	Util_LootSoundTo(client, CONTAINER_SOUND_DONE);
	Loot_Emit(client, s_sContainerKind[type], s_iContainerSource[type]);
}

/** The container of an economy.loot kind, or -1. */
int Container_OfKind(const char[] kind)
{
	for (int i = 0; i < CONTAINER_COUNT; i++)
	{
		if (StrEqual(kind, s_sContainerKind[i]))
		{
			return i;
		}
	}
	return -1;
}

/** The answer to a search that found no item. */
void Container_ShowFind(int client, int type, int gems, int cents, int luckyCoins, int xp)
{
	char found[96];
	Container_FindText(gems, cents, luckyCoins, xp, found, sizeof(found));
	if (found[0] == '\0')
	{
		PrintToChat(client, "\x07FFFFFFThe %s was empty.", s_sContainerLabel[type]);
		return;
	}
	PrintToChat(client, "\x07FFFFFFYou have found: \x07%s%s", SUPPLY_RARITY_MYTHIC, found);
}

/** The server refused a search: this player searched as many as give something in one hour. */
void Container_ShowCap(int client, int type)
{
	char many[48];
	Titan_Plural(s_sContainerLabel[type], many, sizeof(many));
	PrintToChat(client, "\x07FFFFFFThe %s was empty. You have searched a lot of %s, try again in a while.", s_sContainerLabel[type], many);
}
