// titan-hud: gravestones (#255). A player with a Gravestone Message equipped
// (snapshot `loadout.slots.gravestone`, include/titan/item-effects.inc) leaves
// a small TF2 gravestone where they die. Players near it read their name and
// message in a TF2 annotation above the stone (#1571), like the old
// gravestones plugin: from GRAVE_RANGE, for as long as the stone stands, with
// no aiming, no sound and no distance line.
// - A player sees at most GRAVE_MOST annotations, the nearest stones first,
//   none through a wall, and never two that cover each other.
// - Stands TITAN_FX_GRAVESTONE_SECONDS; one per player, TITAN_FX_GRAVESTONE_CAP
//   per server (the oldest makes room), none when edicts run short; all gone at
//   a round start, a map change and a plugin unload.
// - Not solid and in no collision group that meets anything: players, shots,
//   buildings and robots pass through it.
// - Only on the map's own floor, never in or next to a spawn room, never on an
//   objective. In MvM it stands a step behind the player, clear of the revive
//   marker.
// - A Dead Ringer death leaves the same stone as a real one: a missing or a
//   different one would give the Spy away. Their real death moves it.
// - Bots never leave one, and players who turned Gravestones off get none sent.
// - The server checked the text (and Titan+ for an own one); it is checked again here.
// Off on Slender Fortress, like the title over the head.

#define GRAVE_TICK            0.25
#define GRAVE_LOG_TICKS       240     // 60 s of GRAVE_TICK
#define GRAVE_LOG_STONES      5       // stones a map whose annotation is logged one by one
#define GRAVE_RANGE           700.0   // as in the old plugin
#define GRAVE_RANGE_KEEP      64.0    // more for one that shows already, so it does not flicker
#define GRAVE_MOST            3
#define GRAVE_APART           150.0
#define GRAVE_HIDDEN          1.0     // seconds behind a wall before it goes
#define GRAVE_ANNOTATION_UP   50.0    // above the floor, as in the old plugin
#define GRAVE_ANNOTATION_BASE 0x7B00  // + stone; clear of the other plugins' annotation ids
#define GRAVE_MIDDLE          22.0    // the stone's middle above the floor
#define GRAVE_SCALE           0.6
#define GRAVE_ROOM_CLEAR      64.0
#define GRAVE_OBJECTIVE_CLEAR 200.0
#define GRAVE_MVM_STEP        40.0

static const char g_sGraveModels[][] =
{
	"models/props_manor/gravestone_01.mdl",
	"models/props_manor/gravestone_02.mdl",
	"models/props_manor/gravestone_03.mdl",
	"models/props_manor/gravestone_04.mdl",
	"models/props_manor/gravestone_05.mdl",
	"models/props_manor/gravestone_06.mdl",
	"models/props_manor/gravestone_07.mdl",
	"models/props_manor/gravestone_08.mdl"
};

static const char g_sGraveZones[][] = { "trigger_capture_area", "func_capturezone" };

// Per player.
static char g_sGraveText[MAXPLAYERS + 1][TITAN_FX_TEXT_LEN];
static bool g_bGraveShow[MAXPLAYERS + 1];
static int g_iGraveShown[MAXPLAYERS + 1];       // bit per stone whose annotation is on their screen
static float g_flGraveSeen[MAXPLAYERS + 1][TITAN_FX_GRAVESTONE_CAP];   // game time they last had it in sight, 0 never

// Per stone.
static int g_iStoneRef[TITAN_FX_GRAVESTONE_CAP] = {INVALID_ENT_REFERENCE, ...};
static int g_iStoneOwner[TITAN_FX_GRAVESTONE_CAP];   // userid, 0 free
static float g_flStoneUntil[TITAN_FX_GRAVESTONE_CAP];
static float g_vStoneMiddle[TITAN_FX_GRAVESTONE_CAP][3];
static char g_sStoneName[TITAN_FX_GRAVESTONE_CAP][MAX_NAME_LENGTH];
static char g_sStoneText[TITAN_FX_GRAVESTONE_CAP][TITAN_FX_TEXT_LEN];
static int g_iStoneNumber[TITAN_FX_GRAVESTONE_CAP];  // which stone of the map it is, from 1
static int g_iStoneReaders[TITAN_FX_GRAVESTONE_CAP]; // times its annotation was put on a screen

static int g_iGravePlaced;    // since the last log line
static int g_iGraveSent;      // annotations put on a screen since the last log line
static int g_iGraveNumber;    // stones this map
static int g_iGraveLogTick;

void Grave_OnMapStart()
{
	for (int i = 0; i < sizeof(g_sGraveModels); i++)
	{
		PrecacheModel(g_sGraveModels[i]);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iGraveShown[client] = 0;
	}
	for (int stone = 0; stone < TITAN_FX_GRAVESTONE_CAP; stone++)
	{
		g_iStoneRef[stone] = INVALID_ENT_REFERENCE;
		g_iStoneOwner[stone] = 0;
		g_flStoneUntil[stone] = 0.0;
	}
	g_iGravePlaced = 0;
	g_iGraveSent = 0;
	g_iGraveNumber = 0;
	g_iGraveLogTick = 0;
	CreateTimer(GRAVE_TICK, Timer_Gravestones, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	LogMessage("Gravestones ready: up to %d at once, %d seconds each, message in a TF2 annotation within %.0f units (#1571)",
		TITAN_FX_GRAVESTONE_CAP, TITAN_FX_GRAVESTONE_SECONDS, GRAVE_RANGE);
}

void Grave_ResetClient(int client)
{
	g_sGraveText[client][0] = '\0';
	g_bGraveShow[client] = true;
	g_iGraveShown[client] = 0;
}

/** Read the equipped message and the Gravestones setting (snapshot loaded, or a section of it changed). */
void Grave_Load(int client)
{
	if (!g_bApi || !Hud_IsHuman(client))
	{
		return;
	}
	char color[TITAN_FX_COLOR_LEN];
	// The item's colour is not used: TF2 draws every annotation in its own colours.
	if (!TitanFx_Read(client, TITAN_FX_SLOT_GRAVESTONE, TITAN_FX_GRAVESTONE_MAX, false, color, sizeof(color),
		g_sGraveText[client], TITAN_FX_TEXT_LEN))
	{
		g_sGraveText[client][0] = '\0';
	}
	int value;
	g_bGraveShow[client] = !TitanAPI_GetSetting(client, "gravestones", value) || value != 0;
}

/** Take a stone and its annotation away and free its place. */
static void Grave_Remove(int stone, const char[] reason)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iGraveShown[client] & (1 << stone))
		{
			Grave_HideTo(client, stone);
		}
	}
	if (g_iStoneOwner[stone] != 0 && g_iStoneReaders[stone] > 0 && g_iStoneNumber[stone] <= GRAVE_LOG_STONES)
	{
		LogMessage("Gravestone %d: annotation removed (%s), it was shown %d time(s)", g_iStoneNumber[stone], reason,
			g_iStoneReaders[stone]);
	}
	int entity = EntRefToEntIndex(g_iStoneRef[stone]);
	g_iStoneRef[stone] = INVALID_ENT_REFERENCE;
	g_iStoneOwner[stone] = 0;
	g_flStoneUntil[stone] = 0.0;
	if (entity > MaxClients)
	{
		RemoveEntity(entity);
	}
}

void Grave_RemoveAll(const char[] reason = "plugin unload")
{
	for (int stone = 0; stone < TITAN_FX_GRAVESTONE_CAP; stone++)
	{
		Grave_Remove(stone, reason);
	}
}

/** teamplay_round_start: the last round's stones go. */
public void Event_GraveRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Grave_RemoveAll("round start");
}

/** Inside a capture zone's own volume (a point's centre can be far from its edge). */
static bool Grave_InZone(const float pos[3])
{
	static const float mins[3] = { -40.0, -40.0, -16.0 };
	static const float maxs[3] = { 40.0, 40.0, 64.0 };
	for (int c = 0; c < sizeof(g_sGraveZones); c++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, g_sGraveZones[c])) != -1)
		{
			TR_ClipRayHullToEntity(pos, pos, mins, maxs, MASK_ALL, entity);
			if (TR_StartSolid() || TR_DidHit())
			{
				return true;
			}
		}
	}
	return false;
}

/** The map's own floor under `pos` (not a cart, a lift or a building) where a stone may stand. */
static bool Grave_Floor(const float pos[3], float floor[3])
{
	if (!TitanSpots_Ground(pos, floor) || TR_GetEntityIndex() != 0
		|| TitanSpots_InTrigger(floor, TITAN_SPOTS_ROOMS, GRAVE_ROOM_CLEAR))
	{
		return false;
	}
	for (int i = 0; i < g_iTitanSpotsObjectiveCount; i++)
	{
		if (GetVectorDistance(floor, g_flTitanSpotsObjectives[i]) < GRAVE_OBJECTIVE_CLEAR)
		{
			return false;
		}
	}
	return !Grave_InZone(floor);
}

/** Where the stone of a death at `pos` stands; false when it may not stand there. */
static bool Grave_Place(const float pos[3], float yaw, float floor[3])
{
	TitanSpots_ReadMap();
	if (Titan_IsMvM())
	{
		float angles[3], back[3], from[3], to[3];
		angles[1] = yaw;
		GetAngleVectors(angles, back, NULL_VECTOR, NULL_VECTOR);
		to = pos;
		to[0] -= back[0] * GRAVE_MVM_STEP;
		to[1] -= back[1] * GRAVE_MVM_STEP;
		from = pos;
		from[2] += GRAVE_MIDDLE;
		back = to;
		back[2] += GRAVE_MIDDLE;
		TR_TraceRayFilter(from, back, MASK_PLAYERSOLID, RayType_EndPoint, TitanSpots_TraceWorld);
		if (!TR_DidHit() && Grave_Floor(to, floor))
		{
			return true;
		}
	}
	return Grave_Floor(pos, floor);
}

/** player_death: the victim's stone. A Dead Ringer death is treated as a real one on purpose. */
void Grave_OnDeath(Event event)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Hud_IsHuman(client) || g_sGraveText[client][0] == '\0' || Hud_IsSF2())
	{
		return;
	}
	float pos[3], angles[3], floor[3];
	GetClientAbsOrigin(client, pos);
	GetClientEyeAngles(client, angles);
	if (!Grave_Place(pos, angles[1], floor) || !Titan_CanSpawnEntity())
	{
		return;
	}
	int owner = GetClientUserId(client);
	int stone = Grave_PickSlot(g_iStoneOwner, g_flStoneUntil, TITAN_FX_GRAVESTONE_CAP, owner);
	Grave_Remove(stone, "newer stone");

	int entity = CreateEntityByName("prop_dynamic_override");
	if (!Titan_IsValidEnt(entity))
	{
		return;
	}
	DispatchKeyValue(entity, "model", g_sGraveModels[GetRandomInt(0, sizeof(g_sGraveModels) - 1)]);
	DispatchKeyValue(entity, "solid", "0");
	DispatchKeyValue(entity, "disableshadows", "1");
	DispatchKeyValue(entity, "targetname", "titan_gravestone");
	SetEntPropFloat(entity, Prop_Send, "m_flModelScale", GRAVE_SCALE);
	angles[0] = 0.0;
	angles[2] = 0.0;
	TeleportEntity(entity, floor, angles, NULL_VECTOR);
	if (!DispatchSpawn(entity))
	{
		RemoveEntity(entity);
		return;
	}
	SetEntProp(entity, Prop_Send, "m_nSolidType", 0);       // SOLID_NONE
	SetEntProp(entity, Prop_Send, "m_CollisionGroup", 1);   // debris: meets nothing
	SDKHook(entity, SDKHook_SetTransmit, Grave_Transmit);

	g_iStoneRef[stone] = EntIndexToEntRef(entity);
	g_iStoneOwner[stone] = owner;
	g_flStoneUntil[stone] = GetGameTime() + float(TITAN_FX_GRAVESTONE_SECONDS);
	g_vStoneMiddle[stone] = floor;
	g_vStoneMiddle[stone][2] += GRAVE_MIDDLE;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	TitanFx_CopyPlain(name, g_sStoneName[stone], MAX_NAME_LENGTH);
	strcopy(g_sStoneText[stone], TITAN_FX_TEXT_LEN, g_sGraveText[client]);
	g_iStoneNumber[stone] = ++g_iGraveNumber;
	g_iStoneReaders[stone] = 0;
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		g_flGraveSeen[viewer][stone] = 0.0;
	}
	g_iGravePlaced++;
}

/** Players who turned Gravestones off are not sent any. */
public Action Grave_Transmit(int entity, int viewer)
{
	return viewer > 0 && viewer <= MaxClients && !g_bGraveShow[viewer] ? Plugin_Handled : Plugin_Continue;
}

/** Put a stone's annotation on `client`'s screen, for the time the stone has left. */
static void Grave_ShowTo(int client, int stone)
{
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	char text[256];
	FormatEx(text, sizeof(text), "%s\n\"%s\"", g_sStoneName[stone], g_sStoneText[stone]);
	Titan_HintSafe(text, sizeof(text));
	event.SetFloat("worldPosX", g_vStoneMiddle[stone][0]);
	event.SetFloat("worldPosY", g_vStoneMiddle[stone][1]);
	event.SetFloat("worldPosZ", g_vStoneMiddle[stone][2] - GRAVE_MIDDLE + GRAVE_ANNOTATION_UP);
	event.SetInt("id", GRAVE_ANNOTATION_BASE + stone);
	event.SetFloat("lifetime", g_flStoneUntil[stone] - GetGameTime());
	event.SetString("text", text);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", false);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(client);
	event.Cancel();
	g_iGraveShown[client] |= 1 << stone;
	g_iGraveSent++;
	if (++g_iStoneReaders[stone] == 1 && g_iStoneNumber[stone] <= GRAVE_LOG_STONES)
	{
		LogMessage("Gravestone %d: annotation shown", g_iStoneNumber[stone]);
	}
}

static void Grave_HideTo(int client, int stone)
{
	g_iGraveShown[client] &= ~(1 << stone);
	if (!Hud_IsHuman(client))
	{
		return;
	}
	Event event = CreateEvent("hide_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetInt("id", GRAVE_ANNOTATION_BASE + stone);
	event.FireToClient(client);
	event.Cancel();
}

/** The stones near `client` with nothing of the map in between now or a moment ago, a bit each. */
static int Grave_InSight(int client, const float eye[3], float now)
{
	int sight = 0;
	for (int stone = 0; stone < TITAN_FX_GRAVESTONE_CAP; stone++)
	{
		if (g_iStoneOwner[stone] == 0 || GetVectorDistance(eye, g_vStoneMiddle[stone]) > GRAVE_RANGE + GRAVE_RANGE_KEEP)
		{
			continue;
		}
		TR_TraceRayFilter(eye, g_vStoneMiddle[stone], MASK_SOLID_BRUSHONLY, RayType_EndPoint, TitanSpots_TraceWorld);
		if (!TR_DidHit())
		{
			g_flGraveSeen[client][stone] = now;
		}
		if (g_flGraveSeen[client][stone] > 0.0 && now - g_flGraveSeen[client][stone] <= GRAVE_HIDDEN)
		{
			sight |= 1 << stone;
		}
	}
	return sight;
}

/** Stones whose time is up go; players near one read it. */
public Action Timer_Gravestones(Handle timer)
{
	float now = GetGameTime();
	int standing = 0;
	for (int stone = 0; stone < TITAN_FX_GRAVESTONE_CAP; stone++)
	{
		if (g_iStoneOwner[stone] == 0)
		{
			continue;
		}
		if (now >= g_flStoneUntil[stone] || EntRefToEntIndex(g_iStoneRef[stone]) <= MaxClients)
		{
			Grave_Remove(stone, "time up");
			continue;
		}
		standing++;
	}
	if (++g_iGraveLogTick >= GRAVE_LOG_TICKS)
	{
		g_iGraveLogTick = 0;
		if (g_iGravePlaced > 0)
		{
			LogMessage("Gravestones: %d placed in the last minute, %d standing, annotations shown %d time(s)", g_iGravePlaced,
				standing, g_iGraveSent);
			g_iGravePlaced = 0;
			g_iGraveSent = 0;
		}
	}
	if (standing == 0)
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hud_IsHuman(client))
		{
			continue;
		}
		int pick = 0;
		if (g_bGraveShow[client])
		{
			float eye[3];
			GetClientEyePosition(client, eye);
			pick = Grave_PickNear(g_vStoneMiddle, TITAN_FX_GRAVESTONE_CAP, eye, Grave_InSight(client, eye, now),
				g_iGraveShown[client], GRAVE_RANGE, GRAVE_RANGE_KEEP, GRAVE_APART, GRAVE_MOST);
		}
		int change = pick ^ g_iGraveShown[client];
		for (int stone = 0; change != 0 && stone < TITAN_FX_GRAVESTONE_CAP; stone++)
		{
			if (!(change & (1 << stone)))
			{
				continue;
			}
			if (pick & (1 << stone))
			{
				Grave_ShowTo(client, stone);
			}
			else
			{
				Grave_HideTo(client, stone);
			}
		}
	}
	return Plugin_Continue;
}
