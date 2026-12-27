// titan-consumables: Giant Yourself (titantf/titan#1340). The user grows to
// twice their size for a minute, like "Titanic" in the Titan+ body size
// menu (sm_resize): the model, its hitboxes and the collision box grow
// together (TF2's SetModelScale input); health stays as it is. Refused (not
// spent) while dead, off RED/BLU, when already resized (body size, Beast
// Soul, a giant robot) and where there is no room to grow; on a slope the user is
// lifted just enough to stand clear of the ground (#2629). The size goes back
// when the time is up, on death or respawn, on disconnect and on a plugin
// unload. Normal servers and MvM only (Slots_ModeAllows).
//
// Royal Titan and Mega Hulk (#286) are the same with a huge health pool, no
// healing, another speed and a colour (colossus.sp). They wait for the server's
// answer (Giant_Waits), there is one of a kind at a time, and each has a server
// wait. A Royal Titan has 45 seconds and ends with the round too; the wait
// starts with him. A Mega Hulk (#1906) has no timer: he is one until he dies,
// respawns, changes team or leaves, or the map ends; the wait starts then.
// playerboss.sp (#1229) uses the size helpers too.

#define GIANT_SOUND "items/powerup_pickup_strength.wav"

#define GIANT_YOURSELF 0
#define GIANT_ROYAL 1
#define GIANT_HULK 2
#define GIANT_KINDS 3
#define COLOSSUS_POWERS 4 // the columns of s_flGiantPower
#define GIANT_LIFT_STEP 4.0
#define HULK_BODY_MAX 200000 // under the health limit of the x1000 servers

static const char s_sGiantFunction[GIANT_KINDS][] = { GIANT_FUNCTION, ROYALTITAN_FUNCTION, MEGAHULK_FUNCTION };
static const char s_sGiantName[GIANT_KINDS][] = { "Giant Yourself", "Royal Titan", "Mega Hulk" };
static const char s_sGiantHex[GIANT_KINDS][] = { "FF8C00", "FFC83C", "5AD23C" };
static const float s_flGiantScale[GIANT_KINDS] = { 2.0, 1.75, 2.25 };
static const float s_flGiantSeconds[GIANT_KINDS] = { 60.0, 45.0, 0.0 }; // 0 = until death
static const int s_iGiantBody[GIANT_KINDS] = { 0, 10000, 100000 }; // health, 0 = the player's own body
// Move speed, time between shots or swings, reload time and damage, each times what the player has (colossus.sp).
static const float s_flGiantPower[GIANT_KINDS][COLOSSUS_POWERS] = { { 1.0, 1.0, 1.0, 1.0 }, { 0.75, 1.0, 1.0, 1.0 }, { 0.95, 0.4, 0.3, 2.0 } };
static const int s_iGiantWait[GIANT_KINDS] = { 0, 120, 600 }; // seconds between two on one server
static const int s_iGiantColor[GIANT_KINDS][3] = { { 255, 255, 255 }, { 255, 200, 60 }, { 40, 255, 40 } };

static int s_iGiantUserId[MAXPLAYERS + 1]; // userid while this item made the player giant
static Handle s_hGiantTimer[MAXPLAYERS + 1];
static int s_iGiantKind[MAXPLAYERS + 1];
static int s_iGiantAt[GIANT_KINDS]; // GetTime() when the wait of the last one started (0 = never)

void Giant_Init()
{
	HookEvent("player_spawn", Giant_OnSpawnOrDeath);
	HookEvent("player_death", Giant_OnSpawnOrDeath);
	HookEvent("player_team", Giant_OnTeam);
	HookEvent("teamplay_round_win", Giant_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEventEx("teamplay_round_stalemate", Giant_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEventEx("arena_win_panel", Giant_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Giant_OnRoundEdge, EventHookMode_PostNoCopy); // a restarted round
}

/** GIANT_YOURSELF, GIANT_ROYAL or GIANT_HULK for its function, else -1. */
int Giant_Kind(const char[] fn)
{
	for (int kind = 0; kind < GIANT_KINDS; kind++)
	{
		if (StrEqual(fn, s_sGiantFunction[kind]))
		{
			return kind;
		}
	}
	return -1;
}

/** Royal Titan and Mega Hulk wait for the server's answer (Results_WaitsForResult). */
bool Giant_Waits(const char[] fn)
{
	return Giant_Kind(fn) > GIANT_YOURSELF;
}

void Giant_Precache()
{
	PrecacheSound(GIANT_SOUND);
	ColossusLook_Precache();
}

/** TF2's own SetModelScale input: the model, hitboxes and collision box grow together. Who grows on a slope is lifted out of the ground first. */
void Giant_SetScale(int client, float scale)
{
	float lift;
	if (scale > 1.0 && Giant_Fits(client, scale, lift) && lift > 2.0)
	{
		float pos[3];
		GetClientAbsOrigin(client, pos);
		pos[2] += lift;
		TeleportEntity(client, pos, NULL_VECTOR, NULL_VECTOR);
	}
	char value[16];
	FormatEx(value, sizeof(value), "%.2f 0", scale);
	SetVariantString(value);
	AcceptEntityInput(client, "SetModelScale");
	SetEntPropFloat(client, Prop_Send, "m_flModelScale", scale);
}

public bool Giant_TraceWorld(int entity, int contentsMask, any data)
{
	return entity == 0 || entity > MaxClients; // the map and props: players move out of the way
}

/** The map, props and buildings; not what players walk through: debris (1-3), weapons (11), projectiles (13, 20, 24, 27) and shields (23). */
public bool Giant_TraceRoom(int entity, int contentsMask, any data)
{
	if (entity <= MaxClients)
	{
		return entity == 0;
	}
	switch (GetEntProp(entity, Prop_Data, "m_CollisionGroup"))
	{
		case 1, 2, 3, 11, 13, 20, 23, 24, 27:
		{
			return false;
		}
	}
	return true;
}

/**
 * The player's hull at `scale` fits where they stand, `lift` units higher. The
 * wider hull reaches into any slope, up to 24 units for each time the normal
 * width on the steepest ground they can stand on (45 degrees).
 */
bool Giant_Fits(int client, float scale, float &lift = 0.0)
{
	float feet[3], pos[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, feet);
	mins[0] = -24.0 * scale;
	mins[1] = -24.0 * scale;
	maxs[0] = 24.0 * scale;
	maxs[1] = 24.0 * scale;
	maxs[2] = 82.0 * scale;
	pos = feet;
	for (lift = 2.0; lift <= 2.0 + 24.0 * (scale - 1.0) + GIANT_LIFT_STEP; lift += GIANT_LIFT_STEP)
	{
		pos[2] = feet[2] + lift;
		TR_TraceHullFilter(pos, pos, mins, maxs, MASK_PLAYERSOLID, Giant_TraceRoom, client);
		if (!TR_DidHit())
		{
			return true;
		}
	}
	return false;
}

/** Already another size: body size, Beast Soul's giant form, a giant robot. */
bool Giant_Resized(int client)
{
	return GetEntPropFloat(client, Prop_Send, "m_flModelScale") != 1.0 || TF2_IsPlayerInCondition(client, TFCond_HalloweenGiant);
}

/** The health this kind gives `client`, 0 = their own. A Mega Hulk has at least twice what he had, up to HULK_BODY_MAX (x1000 servers). */
static int Giant_Body(int client, int kind)
{
	int body = s_iGiantBody[kind];
	if (kind != GIANT_HULK)
	{
		return body;
	}
	int own = Colossus_OwnMax(client);
	int twice = own > HULK_BODY_MAX / 2 ? HULK_BODY_MAX : own * 2;
	return twice > body ? twice : body;
}

/** The player's own max health is as high as this kind's (x1000 servers). */
static bool Giant_NoGain(int client, int kind)
{
	return s_iGiantBody[kind] > 0 && Colossus_OwnMax(client) >= Giant_Body(client, kind);
}

/** Someone on this server is one of this kind now; never asked for a Giant Yourself. */
static bool Giant_Taken(int kind)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iGiantBody[kind] > 0 && s_iGiantUserId[client] != 0 && s_iGiantKind[client] == kind)
		{
			return true;
		}
	}
	return false;
}

/** Refusals before the consume: the item is not spent. */
bool Giant_CheckUsable(int client, int kind)
{
	int left = Spectacle_WaitLeft(s_iGiantAt[kind], s_iGiantWait[kind]);
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
	}
	else if (GetClientTeam(client) < 2)
	{
		Titan_PrintPlain(client, "\x07FF4040Join a team first. The item was not consumed.");
	}
	else if (s_iGiantUserId[client] != 0 || Giant_Resized(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You are already another size. The item was not consumed.");
	}
	else if (Giant_Taken(kind))
	{
		Titan_PrintPlain(client, "\x07FF4040Someone is already the %s. The item was not consumed.", s_sGiantName[kind]);
	}
	else if (left > 0)
	{
		Cons_PrintCooldown(client, s_sGiantName[kind], left);
	}
	else if (Giant_NoGain(client, kind))
	{
		Titan_PrintPlain(client, "\x07FF4040Your own health is already as high as this gives. The item was not consumed.");
	}
	else if (!Giant_Fits(client, s_flGiantScale[kind]))
	{
		Titan_PrintPlain(client, "\x07FF4040There is no room to grow here. Move to an open space and try again. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: giant for this kind's time, or until death. False = refund. */
bool Giant_Apply(int client, int kind)
{
	if (!IsPlayerAlive(client) || GetClientTeam(client) < 2 || s_iGiantUserId[client] != 0 || Giant_Resized(client)
		|| Giant_Taken(kind) || Spectacle_WaitLeft(s_iGiantAt[kind], s_iGiantWait[kind]) > 0 || Giant_NoGain(client, kind)
		|| !Giant_Fits(client, s_flGiantScale[kind]))
	{
		return false;
	}
	int body = Giant_Body(client, kind);
	Giant_SetScale(client, s_flGiantScale[kind]);
	s_iGiantUserId[client] = GetClientUserId(client);
	s_iGiantKind[client] = kind;
	s_iGiantAt[kind] = GetTime(); // one without a timer starts it again at the end
	if (body > 0)
	{
		Colossus_On(client, body, s_flGiantPower[kind], s_iGiantColor[kind], kind == GIANT_HULK);
	}
	delete s_hGiantTimer[client];
	char span[32] = "until they die";
	if (s_flGiantSeconds[kind] > 0.0)
	{
		s_hGiantTimer[client] = CreateTimer(s_flGiantSeconds[kind], Timer_GiantEnd, client, TIMER_FLAG_NO_MAPCHANGE);
		FormatEx(span, sizeof(span), "for %d seconds", RoundToFloor(s_flGiantSeconds[kind]));
	}
	EmitSoundToAll(GIANT_SOUND, client);
	char news[64] = "is twice the size";
	if (body > 0)
	{
		Titan_FormatNumber(body, news, sizeof(news));
		Format(news, sizeof(news), "is a giant with %s health", news);
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used \x07%s%s\x01 and %s %s!", name, s_sGiantHex[kind], s_sGiantName[kind], news, span);
	LogMessage("%s: %L grew to %.2fx with %d health %s", s_sGiantName[kind], client, s_flGiantScale[kind], GetClientHealth(client), span);
	return true;
}

/** This kind is over for `client`, who may be on the way out: the wait of one without a timer starts now. */
static void Giant_Over(int client, int kind)
{
	s_iGiantUserId[client] = 0;
	if (s_flGiantSeconds[kind] == 0.0)
	{
		s_iGiantAt[kind] = GetTime();
	}
	LogMessage("%s: slot %d is back to normal", s_sGiantName[kind], client);
}

/** Back to normal size when this item made the player giant. */
static void Giant_End(int client, bool tell)
{
	if (s_iGiantUserId[client] == 0)
	{
		return;
	}
	bool same = IsClientInGame(client) && GetClientUserId(client) == s_iGiantUserId[client];
	int kind = s_iGiantKind[client];
	Giant_Over(client, kind);
	delete s_hGiantTimer[client];
	if (same)
	{
		Colossus_Off(client); // nothing for a Giant Yourself
	}
	if (!same || GetEntPropFloat(client, Prop_Send, "m_flModelScale") != s_flGiantScale[kind])
	{
		return; // gone, or something else set another size since
	}
	Giant_SetScale(client, 1.0);
	if (tell && IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "Your \x07%s%s\x01 wore off.", s_sGiantHex[kind], s_sGiantName[kind]);
	}
}

public Action Timer_GiantEnd(Handle timer, int client)
{
	s_hGiantTimer[client] = null; // this timer ends now; Giant_End must not delete it
	Giant_End(client, true);
	return Plugin_Stop;
}

public void Giant_OnSpawnOrDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && !(StrEqual(name, "player_death") && (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)))
	{
		Giant_End(client, false);
	}
}

public void Giant_OnTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && !event.GetBool("disconnect"))
	{
		Giant_End(client, false);
	}
}

/** The round is over: a Royal Titan ends. A Giant Yourself keeps its minute, and a Mega Hulk goes on until he dies or respawns. */
public void Giant_OnRoundEdge(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iGiantUserId[client] != 0 && s_iGiantKind[client] == GIANT_ROYAL)
		{
			Giant_End(client, true);
		}
	}
}

void Giant_ResetClient(int client)
{
	if (s_iGiantUserId[client] != 0)
	{
		Giant_Over(client, s_iGiantKind[client]);
	}
	Colossus_Forget(client);
	delete s_hGiantTimer[client];
}

/** Map end: TIMER_FLAG_NO_MAPCHANGE already closed the timers, and the new map spawns everyone at normal size. */
void Giant_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_hGiantTimer[client] = null;
		Giant_ResetClient(client);
	}
}

/** Plugin unload: everyone this item made giant goes back to normal size. */
void Giant_RemoveAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Giant_End(client, false);
	}
}
