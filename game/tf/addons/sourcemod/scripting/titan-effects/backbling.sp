// titan-effects: backblings (#332). The model of a player's Backbling item on
// their back, on all nine classes. It sits on TF2's "flag" attachment, as the
// briefcase of the supply run does (titan-missions/sidequest-supply.sp), so it
// moves with the body in every animation.
//
// Every model is one of TF2's own, so nobody downloads anything. The shop's
// copy of these rows is packages/contracts/src/backblings.ts; the test
// scripts/game/backbling.test.ts keeps the two the same.
//
// One timer puts it on and takes it off, so a spawn, another class, a loadout
// change and the end of a cloak need no code of their own. Only what must not
// wait does not: a cloak, a disguise and a death take it off at once.
//
// A disguised Spy shows none, and none of the player they copy either.
//
// The wearer does not see their own in first person, so a chat line says when
// it shows. The log says once per item what the loadout gave, what was made and
// where it sits, and that another player was sent it.

/** Seconds between two looks at every player. */
#define BACKBLING_CHECK 0.5
#define BACKBLING_ATTACHMENT "flag"
/** EF_PARENT_ANIMATES: the model moves in every frame the player does. */
#define BACKBLING_EFFECTS 0x200
/** No loadout was read for this player yet; -1 is an empty slot. */
#define BACKBLING_UNREAD -2
/** Bytes of the name in the chat line, so the whole line fits (254). */
#define BACKBLING_NAME_LEN 64

/**
 * Where a model goes. On the attachment x is the player's left, y is down and z
 * is away from the back; `z` here is measured from the back itself (s_fBack).
 * The roll is always 0.
 */
enum struct BackblingRow
{
	char slug[24];      // the item's function
	char model[64];
	float scale;
	float pitch;
	float yaw;
	float x;
	float y;
	float z;
}

static const BackblingRow s_Backblings[] =
{
	{ "traffic_cone", "models/props_gameplay/orange_cone001.mdl", 0.6, -90.0, 90.0, 0.0, 14.3, 7.1 },
	{ "bucket", "models/props_2fort/metalbucket001.mdl", 0.75, -90.0, 90.0, 0.0, 12.0, 6.7 },
	{ "milk_jug", "models/props_2fort/milkjug001.mdl", 0.5, -90.0, 90.0, 0.0, 14.3, 5.7 },
	{ "wall_clock", "models/props_spytech/wall_clock.mdl", 0.75, -90.0, 90.0, 0.0, 2.0, -1.0 },
	{ "oil_drum", "models/props_2fort/oildrum.mdl", 0.5, -90.0, 90.0, 0.0, 16.7, 7.0 },
	{ "lantern", "models/props_2fort/lantern001_off.mdl", 0.65, -90.0, 90.0, 0.0, 19.3, 3.1 },
	{ "jack_o_lantern", "models/props_halloween/jackolantern_01.mdl", 0.45, -90.0, 90.0, 0.0, 13.9, 8.4 },
	{ "gargoyle", "models/props_halloween/gargoyle_backpack.mdl", 0.6, -90.0, 90.0, 0.0, 14.1, 5.2 },
	{ "great_sword", "models/weapons/c_models/c_claymore/c_claymore.mdl", 0.9, -90.0, -125.0, -9.7, -11.0, 0.3 }
};

/** From the attachment to the back of the body, by TFClassType. */
static const float s_fBack[] =
{
	0.0,  // none
	1.0,  // Scout
	-2.0, // Sniper
	-4.0, // Soldier
	-3.0, // Demoman
	2.0,  // Medic
	-3.0, // Heavy
	4.0,  // Pyro
	-5.0, // Spy
	-5.0  // Engineer
};

/** What the model on the back was made for; anything else needs a new one. */
static int s_iRow[MAXPLAYERS + 1];
static int s_iBody[MAXPLAYERS + 1];
static TFClassType s_eClass[MAXPLAYERS + 1];
static float s_fSize[MAXPLAYERS + 1];

/** The row the loadout gave last, and what was said and logged about that one. */
static int s_iSlot[MAXPLAYERS + 1] = { BACKBLING_UNREAD, ... };
static char s_sName[MAXPLAYERS + 1][BACKBLING_NAME_LEN];
static bool s_bTell[MAXPLAYERS + 1];      // the wearer still has to hear when it shows
static bool s_bPutOnHere[MAXPLAYERS + 1]; // equipped on this map, not worn when they came
static int s_iLogged[MAXPLAYERS + 1];     // a bit per class it was put on
static bool s_bLoggedNone[MAXPLAYERS + 1];
static bool s_bLoggedSent[MAXPLAYERS + 1];
static bool s_bLoggedOwn[MAXPLAYERS + 1];
static Cookie s_hTold;                    // the item the player was told about last

void Backbling_Init()
{
	if (GetFeatureStatus(FeatureType_Native, "Cookie.Cookie") == FeatureStatus_Available)
	{
		s_hTold = new Cookie("titan_backbling_told", "The Backbling the player was last told about", CookieAccess_Private);
	}
	HookEvent("player_death", Event_BackblingDeath);
	CreateTimer(BACKBLING_CHECK, Timer_Backbling, _, TIMER_REPEAT);
}

void Backbling_OnMapStart()
{
	for (int row = 0; row < sizeof(s_Backblings); row++)
	{
		PrecacheModel(s_Backblings[row].model, true);
	}
}

/** The row of an item function, -1 when it is not listed. */
int Backbling_Find(const char[] itemFunction)
{
	for (int row = 0; row < sizeof(s_Backblings); row++)
	{
		if (StrEqual(s_Backblings[row].slug, itemFunction))
		{
			return row;
		}
	}
	return -1;
}

/** Someone new in this player slot. */
void Backbling_Reset(int client)
{
	s_iSlot[client] = BACKBLING_UNREAD;
	s_bTell[client] = false;
}

/** The row of what the loadout has in the slot, -1 for nothing. Another item than before is logged and told. */
int Backbling_FromSlot(int client, const char[] itemFunction, const char[] name)
{
	int row = itemFunction[0] == '\0' ? -1 : Backbling_Find(itemFunction);
	int before = s_iSlot[client];
	if (row == before)
	{
		return row;
	}
	s_iSlot[client] = row;
	s_bTell[client] = row != -1;
	s_bPutOnHere[client] = before != BACKBLING_UNREAD;
	s_iLogged[client] = 0;
	s_bLoggedNone[client] = false;
	s_bLoggedSent[client] = false;
	s_bLoggedOwn[client] = false;
	char plain[EFFECT_NAME_LEN];
	strcopy(plain, sizeof(plain), name);
	Titan_RemoveHexColors(plain, sizeof(plain));
	strcopy(s_sName[client], sizeof(s_sName[]), plain);
	if (row != -1)
	{
		LogMessage("Backbling: %L has \"%s\" in the loadout", client, itemFunction);
	}
	else if (itemFunction[0] != '\0')
	{
		LogMessage("Backbling: %L has \"%s\" in the loadout, which this server does not know", client, itemFunction);
	}
	else if (before != BACKBLING_UNREAD)
	{
		LogMessage("Backbling: %L took it off", client);
	}
	return row;
}

/**
 * One line that says when the wearer sees it: after they equipped it here, and
 * once for one they equipped elsewhere.
 */
static void Backbling_Tell(int client)
{
	if (!s_bTell[client])
	{
		return;
	}
	char slug[sizeof(BackblingRow::slug)];
	strcopy(slug, sizeof(slug), s_Backblings[g_iBackbling[client]].slug);
	bool saved = s_hTold != null && AreClientCookiesCached(client);
	if (!s_bPutOnHere[client])
	{
		if (!saved)
		{
			return; // the cookies come a moment later: the next one put on tells it
		}
		char told[sizeof(BackblingRow::slug)];
		s_hTold.Get(client, told, sizeof(told));
		if (StrEqual(told, slug))
		{
			s_bTell[client] = false;
			return;
		}
	}
	s_bTell[client] = false;
	if (saved)
	{
		s_hTold.Set(client, slug);
	}
	if (g_Settings[client].choseLowPerformance)
	{
		PrintToChat(client, "%s %s is on your back, and others see it. %s", CHAT_TAG, s_sName[client], TITAN_LOWPERF_TEXT);
	}
	else
	{
		PrintToChat(client, "%s %s is on your back, and others see it. You see it when you taunt or type !tp.", CHAT_TAG, s_sName[client]);
	}
	LogMessage("Backbling: told %L when \"%s\" shows", client, slug);
}

public void Event_BackblingDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Effects_IsHuman(client))
	{
		Backbling_Remove(client);
	}
}

public Action Timer_Backbling(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Effects_IsHuman(client))
		{
			Backbling_Check(client);
		}
	}
	return Plugin_Continue;
}

/** A model without the attachment (a ghost, some bosses) has no back to wear it on. */
static bool Backbling_Shows(int client)
{
	return g_iBackbling[client] != -1 && IsPlayerAlive(client) && !Titan_IsHidden(client)
		&& !Effects_IsGhost(client) && LookupEntityAttachment(client, BACKBLING_ATTACHMENT) != 0;
}

/** The paint of the worn copy may have changed (Trail_OnLoadoutChanged does the same). */
void Backbling_OnLoadoutChanged(int client)
{
	int prop = EntRefToEntIndex(g_iBackblingRef[client]);
	if (prop > MaxClients)
	{
		Paint_Apply(prop, g_sBackblingPaint[client]);
	}
}

/** Puts it on, takes it off, or makes a new one for another item, class, body or size. */
static void Backbling_Check(int client)
{
	if (!Backbling_Shows(client))
	{
		Backbling_Remove(client);
		if (g_iBackbling[client] != -1 && IsPlayerAlive(client) && LookupEntityAttachment(client, BACKBLING_ATTACHMENT) == 0)
		{
			Backbling_LogNone(client, "their model has no back to wear it on");
		}
		return;
	}
	if (EntRefToEntIndex(g_iBackblingRef[client]) > MaxClients && s_iRow[client] == g_iBackbling[client]
		&& s_eClass[client] == TF2_GetPlayerClass(client)
		&& s_iBody[client] == GetEntProp(client, Prop_Send, "m_nModelIndex")
		&& s_fSize[client] == GetEntPropFloat(client, Prop_Send, "m_flModelScale"))
	{
		return;
	}
	Backbling_Remove(client);
	if (Backbling_Put(client))
	{
		Backbling_Tell(client);
	}
}

/** Once per item: why nothing is on the back. */
static void Backbling_LogNone(int client, const char[] why)
{
	if (!s_bLoggedNone[client])
	{
		s_bLoggedNone[client] = true;
		char model[PLATFORM_MAX_PATH];
		GetClientModel(client, model, sizeof(model));
		LogMessage("Backbling: %L does not wear \"%s\": %s (%s)", client, s_Backblings[g_iBackbling[client]].slug, why, model);
	}
}

/** False when there is none now; the next look tries again. */
static bool Backbling_Put(int client)
{
	if (!Titan_CanSpawnEntity())
	{
		Backbling_LogNone(client, "the map has no room for another entity");
		return false;
	}
	int prop = CreateEntityByName("prop_dynamic_override");
	if (!Titan_IsValidEnt(prop))
	{
		Backbling_LogNone(client, "the game made no entity");
		return false;
	}
	int row = g_iBackbling[client];
	float size = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	s_iRow[client] = row;
	s_eClass[client] = TF2_GetPlayerClass(client);
	s_iBody[client] = GetEntProp(client, Prop_Send, "m_nModelIndex");
	s_fSize[client] = size;

	float pos[3], angles[3];
	GetClientAbsOrigin(client, pos);
	DispatchKeyValue(prop, "model", s_Backblings[row].model);
	DispatchKeyValue(prop, "solid", "0");
	SetEntPropEnt(prop, Prop_Send, "m_hOwnerEntity", client);
	SetEntProp(prop, Prop_Send, "m_fEffects", BACKBLING_EFFECTS);
	TeleportEntity(prop, pos, NULL_VECTOR, NULL_VECTOR);
	DispatchSpawn(prop);
	SetEntPropFloat(prop, Prop_Send, "m_flModelScale", Titan_ModelScale(s_Backblings[row].model, s_Backblings[row].scale * size));
	Titan_SetParent(client, prop, BACKBLING_ATTACHMENT);
	// With a parent these two are the place on the attachment.
	pos[0] = s_Backblings[row].x * size;
	pos[1] = s_Backblings[row].y * size;
	pos[2] = (s_Backblings[row].z + s_fBack[view_as<int>(s_eClass[client])]) * size;
	angles[0] = s_Backblings[row].pitch;
	angles[1] = s_Backblings[row].yaw;
	TeleportEntity(prop, pos, angles, NULL_VECTOR);
	Paint_Apply(prop, g_sBackblingPaint[client]);
	g_iBackblingRef[client] = EntIndexToEntRef(prop);
	SDKHook(prop, SDKHook_SetTransmit, Hook_Backbling);

	int bit = 1 << view_as<int>(s_eClass[client]);
	if (!(s_iLogged[client] & bit))
	{
		s_iLogged[client] |= bit;
		LogMessage("Backbling: %L wears \"%s\" as class %d: entity %d (%s) on attachment %d of %d (\"%s\")", client, s_Backblings[row].slug,
			s_eClass[client], prop, s_Backblings[row].model, GetEntProp(prop, Prop_Send, "m_iParentAttachment"),
			LookupEntityAttachment(client, BACKBLING_ATTACHMENT), BACKBLING_ATTACHMENT);
	}
	return true;
}

void Backbling_Remove(int client)
{
	int prop = EntRefToEntIndex(g_iBackblingRef[client]);
	g_iBackblingRef[client] = INVALID_ENT_REFERENCE;
	if (prop > MaxClients && IsValidEntity(prop))
	{
		RemoveEntity(prop);
	}
}

/** Every player who sees the wearer from outside, without Low Performance Mode. Outdated content is no reason: the models are TF2's own. */
public Action Hook_Backbling(int entity, int viewer)
{
	Titan_LetHookDecide(entity);
	int client = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (!Effects_IsHuman(viewer) || g_Settings[viewer].choseLowPerformance || !Effects_IsHuman(client)
		|| !Titan_SeesFromOutside(viewer, client))
	{
		return Plugin_Handled;
	}
	if (viewer == client ? !s_bLoggedOwn[client] : !s_bLoggedSent[client])
	{
		Backbling_LogSent(client, viewer);
	}
	return Plugin_Continue;
}

/** Once per item: the first other player who is sent it, and the wearer in a taunt or third person. */
static void Backbling_LogSent(int client, int viewer)
{
	if (viewer == client)
	{
		s_bLoggedOwn[client] = true;
		LogMessage("Backbling: %L sees their own", client);
		return;
	}
	s_bLoggedSent[client] = true;
	LogMessage("Backbling: the one of %L is sent to %L", client, viewer);
}
