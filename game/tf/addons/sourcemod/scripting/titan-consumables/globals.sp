// titan-consumables: shared state, cvars and small helpers (ports of the
// legacy stocks the effects used: CreateCircle, SetTeleportEndPoint,
// CanSpawnEntity, PrintItemMessage, GetRarityColor).

#define CONS_SLOTS 8
#define CONS_ENTITY_RESERVE 208   // free edicts kept (legacy MAXENTITY_SPAWN, 1840 of 2048)
#define CONS_REANIMATOR_LIMIT 5
// Item refs are a legacy id (digits) or a 24 hex StoreItem id (every item made
// on the new site, Titanium variants included), so 16 chars cut them short.
#define CONS_REF_LEN 32

bool g_bApi;
bool g_bHud;
bool g_bLaw;
bool g_bChat;
bool g_bAttrib;

ConVar g_cvSlotPath;
ConVar g_cvSsfssCommand;

int g_iBeamSprite;
int g_iHaloSprite;

void Globals_Init()
{
	g_cvSlotPath = CreateConVar("titan_consumables_slot_path", "loadout.slots.consumable%d",
		"Snapshot path of consumable slot N (1-8) in the items `loadout` section; fields .itemRef .name .quality .function.");
	g_cvSsfssCommand = CreateConVar("titan_consumables_ssfss_command", "",
		"Server command run for Item_SSfSS with the player's Steam3 id as argument (legacy hidden command of another plugin). Empty = item disabled.",
		FCVAR_PROTECTED);
	AutoExecConfig(true, "titan-consumables");
	LoadTranslations("common.phrases");
}

void Globals_OnMapStart()
{
	g_iBeamSprite = PrecacheModel("materials/sprites/laserbeam.vmt");
	g_iHaloSprite = PrecacheModel("materials/sprites/halo01.vmt");
	Aoe_Precache();
	Player_Precache();
	World_Precache();
	Bridge_Precache();
}

bool Cons_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

bool Cons_IsValid(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client);
}

/** Legacy CanSpawnEntity(client): refuse near the entity limit (tell the player). */
bool Cons_CanSpawnEntity(int client = 0)
{
	if (Titan_EntityRoom(CONS_ENTITY_RESERVE))
	{
		return true;
	}
	if (Cons_IsHuman(client))
	{
		PrintToChat(client, "\x07FF4040The server is reaching the entity limit. To protect the server from crashing, the entity you requested was not spawned.");
	}
	return false;
}

/** Legacy GetRarityColor (hex, no "#"). */
void Cons_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "ac00e6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "c887ec", "921B54", "7A1515", "332075", "EB4B4B" };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(rarity, names[i]))
		{
			strcopy(out, maxlen, colors[i]);
			return;
		}
	}
	strcopy(out, maxlen, "7E7E7E");
}

bool Cons_WantsItemMessages(int client)
{
	int enabled = 1;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, "itemNotifications", enabled);
	}
	return enabled != 0;
}

/**
 * Legacy PrintItemMessage(All): "<actor> has <verb>: <item>" in the rarity
 * colour, to players who keep item notifications on. `team` > 0 limits it.
 */
void Cons_PrintItemMessage(int actor, const char[] verb, const char[] quality, const char[] name, int team = 0)
{
	char color[8], display[128];
	Cons_RarityColor(quality, color, sizeof(color));
	strcopy(display, sizeof(display), name);
	Titan_RemoveHexColors(display, sizeof(display));
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i) && (team == 0 || GetClientTeam(i) == team) && Cons_WantsItemMessages(i))
		{
			PrintToChat(i, "\x01%N \x07FFFFFFhas %s: \x07%s%s", actor, verb, color, display);
		}
	}
}

/** Legacy CreateCircle: a ring of beams (horizontal or vertical) for `time` seconds. */
void Cons_CreateCircle(const float pos[3], float radius, float time, float width, const int color[4], bool vertical)
{
	float point[3], prev[3];
	prev[0] = pos[0];
	prev[1] = pos[1] + radius;
	prev[2] = pos[2];
	for (float angle = 0.0; angle <= 2.0 * FLOAT_PI; angle += DegToRad(6.0))
	{
		float x = radius * Cosine(angle);
		float y = radius * Sine(angle);
		if (vertical)
		{
			point[0] = pos[0];
			point[1] = pos[1] + x;
			point[2] = pos[2] + y;
		}
		else
		{
			point[0] = pos[0] + y;
			point[1] = pos[1] + x;
			point[2] = pos[2];
		}
		TE_SetupBeamPoints(point, prev, g_iBeamSprite, g_iHaloSprite, 0, 0, time, width, width, 5, 0.0, color, 3);
		TE_SendToAll();
		prev = point;
	}
}

public bool Cons_TraceIgnorePlayers(int entity, int contentsMask)
{
	return entity > MaxClients || entity == 0;
}

/** Legacy SetTeleportEndPoint: the point 35 units before what the player aims at. */
bool Cons_AimPoint(int client, float out[3])
{
	float origin[3], angles[3], hit[3], dir[3];
	GetClientEyePosition(client, origin);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(origin, angles, MASK_SHOT, RayType_Infinite, Cons_TraceIgnorePlayers);
	bool ok = TR_DidHit(trace);
	if (ok)
	{
		TR_GetEndPosition(hit, trace);
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		for (int i = 0; i < 3; i++)
		{
			out[i] = hit[i] - dir[i] * 35.0;
		}
	}
	delete trace;
	return ok;
}

/** Remove an entity by reference after `seconds` (legacy Timer_EntityCleanup / Timer_Delete). */
void Cons_KillLater(int entity, float seconds)
{
	CreateTimer(seconds, Timer_KillEntity, EntIndexToEntRef(entity), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_KillEntity(Handle timer, int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		AcceptEntityInput(entity, "StopShake");
		RemoveEntity(entity);
	}
	return Plugin_Stop;
}

/** Legacy ShowParticle(pos, name, lifetime). */
void Cons_Particle(const float pos[3], const char[] name, float lifetime)
{
	Titan_CreateParticleAt(name, pos, lifetime);
}

void Cons_LawProgress(int client, const char[] code, int points = 1)
{
	if (g_bLaw && Cons_IsHuman(client))
	{
		Law_Progress(client, 0, code, points);
	}
}
