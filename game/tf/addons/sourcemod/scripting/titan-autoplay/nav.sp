// titan-autoplay: walking routes from TF2's own nav mesh, without an extension.
//
// The map's nav mesh is reached through TF2's VScript NavMesh API, the way
// include/titan/spots.inc does it (#948): a hidden logic_script entity runs
// NavMesh.GetNavAreasFromBuildPath and turns the areas into points.
//
// The answer comes back in the `text` of a game event that this plugin blocks
// before anyone sees it, and not through a targetname like spots.inc: every
// targetname stays in the engine's string pool until the map ends, and
// autoplay asks for a route every few seconds.

#define NAV_POINTS 32         // points kept of one route; the rest is asked for on the way
#define NAV_REACHED 42.0      // this near (2D) a point counts as reached
#define NAV_STEP 18.0         // a player walks up this much without a jump
#define NAV_EXACT 16.0        // the same when a wall is between here and the point after it
#define NAV_SAFE_DROP 264.0   // TF2 hurts nobody for a fall up to here (650 units a second at the bottom)
#define NAV_HOW_LADDER_UP 4   // NavTraverseType: how a route enters an area
#define NAV_HOW_LADDER_DOWN 5
#define NAV_HOW_JUMP 6
#define NAV_HOW_CROUCH 16     // ours, added: the area is crouch only

enum struct NavRoute
{
	int len;       // points in use, 0 = no route
	int at;        // the point walked to now
	float goal[3]; // where it leads
	float nextAsk; // no new route before this time
	int fails;     // answers in a row that there is no way
	float drop;    // the deepest drop that was safe when it asked
	int around;    // what the answer said about deep drops: 2 = down one, there is no other way
	bool lid;      // it leads down through the closed trapdoor under the bot
	int noWay[3];  // the last answer that there is no way, for the log: both nav areas, and what is blocked of them
}

NavRoute g_Route[MAXPLAYERS + 1];
static float s_vPoint[MAXPLAYERS + 1][NAV_POINTS][3];
static int s_iHow[MAXPLAYERS + 1][NAV_POINTS];

static int s_iScript = INVALID_ENT_REFERENCE;
static char s_sEvent[32];       // the event answers come back in
static char s_sReply[1200];
static int s_iAskTick = -1;     // one route a tick, for everyone together
static int s_iAreas = -1;       // nav areas on this map, -1 = no answer yet
static bool s_bNoMeshSaid;      // the log has the line of Nav_Ready for this map
static Profiler s_hProf;

// Trial numbers.
int g_iNavAsks;
int g_iNavFails;
int g_iNavAround; // routes that go around a deep drop
int g_iNavDrops;  // routes with a deep drop, because there is no other way
int g_iNavBad;    // links of the mesh that a bot hung at, and that its next routes leave out
int g_iNavEdge;   // ticks without a sidestep, because it led over an edge
int g_iChargeOff; // times a bot gave up running straight at an enemy
float g_vNoWay[2][3]; // the last ask without a route: from, to
int g_iNavOff;    // ways out of a place that the mesh has no link out of, or past a closed door
float g_flNavMs;
float g_flNavMaxMs;

/** A stretch of the trial begins: its numbers start at zero. */
void Nav_ClearCounts()
{
	g_iNavAsks = 0;
	g_iNavFails = 0;
	g_iNavAround = 0;
	g_iNavDrops = 0;
	g_iNavBad = 0;
	g_iNavEdge = 0;
	g_iNavOff = 0;
	g_iChargeOff = 0;
	g_vNoWay[0] = NULL_VECTOR;
	g_vNoWay[1] = NULL_VECTOR;
	g_flNavMs = 0.0;
	g_flNavMaxMs = 0.0;
}

void Nav_Init()
{
	s_hProf = new Profiler();
	static const char events[][] = { "hltv_message", "hltv_chat", "show_annotation" };
	for (int i = 0; i < sizeof(events); i++)
	{
		if (HookEventEx(events[i], Event_NavReply, EventHookMode_Pre))
		{
			strcopy(s_sEvent, sizeof(s_sEvent), events[i]);
			return;
		}
	}
	LogError("[titan-autoplay] no game event to answer routes with: autoplay cannot walk");
}

void Nav_OnMapStart()
{
	s_iScript = INVALID_ENT_REFERENCE;
	s_iAreas = -1;
	s_bNoMeshSaid = false;
	for (int i = 1; i <= MaxClients; i++)
	{
		Nav_Forget(i);
		g_Route[i].nextAsk = 0.0;
		g_Route[i].fails = 0;
	}
}

void Nav_Cleanup()
{
	int ent = EntRefToEntIndex(s_iScript);
	if (ent > MaxClients)
	{
		RemoveEntity(ent);
	}
	s_iScript = INVALID_ENT_REFERENCE;
}

void Nav_Forget(int client)
{
	g_Route[client].len = 0;
	g_Route[client].at = 0;
	g_Route[client].lid = false;
}

/** Our own answers: read here and never sent on. */
public Action Event_NavReply(Event event, const char[] name, bool dontBroadcast)
{
	char head[5];
	event.GetString("text", head, sizeof(head));
	if (!StrEqual(head, "tap ") && !StrEqual(head, "tac "))
	{
		return Plugin_Continue;
	}
	event.GetString("text", s_sReply, sizeof(s_sReply));
	return Plugin_Handled;
}

static int Nav_Script()
{
	int ent = EntRefToEntIndex(s_iScript);
	if (ent > MaxClients)
	{
		return ent;
	}
	if (s_sEvent[0] == '\0' || !Titan_CanSpawnEntity())
	{
		return -1;
	}
	ent = CreateEntityByName("logic_script");
	if (!Titan_IsValidServerEnt(ent))
	{
		return -1;
	}
	DispatchKeyValue(ent, "targetname", "titan_autoplay");
	DispatchSpawn(ent);
	char set[64];
	FormatEx(set, sizeof(set), "taEvent <- \"%s\"", s_sEvent);
	SetVariantString(set);
	AcceptEntityInput(ent, "RunScriptCode");
	SetVariantString(NAV_SCRIPT);
	AcceptEntityInput(ent, "RunScriptCode");
	SetVariantString(NAV_SCRIPT_PATH);
	AcceptEntityInput(ent, "RunScriptCode");
	SetVariantString(NAV_SCRIPT_OFF);
	AcceptEntityInput(ent, "RunScriptCode");
	SetVariantString(NAV_SCRIPT_BAD);
	AcceptEntityInput(ent, "RunScriptCode");
	s_iScript = EntIndexToEntRef(ent);
	return ent;
}

/** Runs `cmd` now; its answer is in s_sReply. */
static bool Nav_Run(const char[] cmd)
{
	int ent = Nav_Script();
	s_sReply[0] = '\0';
	if (ent == -1)
	{
		return false;
	}
	SetVariantString(cmd);
	AcceptEntityInput(ent, "RunScriptCode"); // runs in this frame
	return s_sReply[0] != '\0';
}

/** Nav areas on this map; 0 without a nav mesh, -1 while TF2 gives no answer. */
int Nav_Areas()
{
	if (s_iAreas < 0 && Nav_Run("TA_Count()"))
	{
		int at = 4, skip;
		at += StringToIntEx(s_sReply[at], skip);
		StringToIntEx(s_sReply[at], s_iAreas);
	}
	return s_iAreas;
}

/** Can a bot walk on this map? If not, the log says why, once a map. */
bool Nav_Ready()
{
	int areas = Nav_Areas();
	if (areas <= 0 && !s_bNoMeshSaid)
	{
		s_bNoMeshSaid = true;
		char map[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		LogMessage("autoplay stays off on %s: %s (#1417)", map,
			areas == 0 ? "the map has no nav mesh" : "TF2 did not say whether it has a nav mesh");
	}
	return areas > 0;
}

/**
 * How far this player can fall without losing half of the health they have. TF2 takes a share of the MOST health for a
 * fall, 13% for 390 units. x1000 raises that number by thousands, and who has less than the share dies of any
 * deep drop: on Orange Plaza the bot fell to its death about 60 times in one evening (#1417).
 */
float Nav_SafeDrop(int client)
{
	int most = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	int res = GetPlayerResourceEntity();
	if (res != -1)
	{
		most = GetEntProp(res, Prop_Send, "m_iMaxHealth", _, client); // with the weapons' extra health
	}
	if (most < 1 || most > 1000)
	{
		return NAV_SAFE_DROP;
	}
	float speed = 2500.0 * float(GetClientHealth(client)) / float(most);
	float drop = speed * speed / 1600.0;
	return drop > NAV_SAFE_DROP ? drop : NAV_SAFE_DROP;
}

/** Did it lose so much health since it asked that a drop close ahead is too deep now? Once a route: the next ask knows it. */
bool Nav_Weaker(int client, const float from[3])
{
	int at = g_Route[client].at;
	if (at >= g_Route[client].len || g_Route[client].drop <= NAV_SAFE_DROP)
	{
		return false; // a drop down to there hurts nobody
	}
	float safe = Nav_SafeDrop(client);
	if (safe >= g_Route[client].drop)
	{
		return false;
	}
	float z = from[2];
	for (int i = at; i < g_Route[client].len && i < at + 4; i++)
	{
		if (z - s_vPoint[client][i][2] > safe)
		{
			return true;
		}
		z = s_vPoint[client][i][2];
	}
	return false;
}

/** For the measuring run: what the check of the mesh found, as text, and the time of its longest part. */
void Nav_Check(char[] text, int maxlen)
{
	strcopy(text, maxlen, "no answer");
	int ent = Nav_Script();
	if (ent == -1)
	{
		return;
	}
	SetVariantString(NAV_CHECK);
	AcceptEntityInput(ent, "RunScriptCode");
	bool ok = Nav_Run("TA_Links()");
	float worst;
	char cmd[24];
	for (int i = 0; ok && i < 60; i++)
	{
		FormatEx(cmd, sizeof(cmd), "TA_Pair(%d)", i);
		s_hProf.Start();
		ok = Nav_Run(cmd);
		s_hProf.Stop();
		float ms = s_hProf.Time * 1000.0;
		worst = ms > worst ? ms : worst;
		if (!ok)
		{
			FormatEx(text, maxlen, "no answer for pair %d after %.1f ms", i, ms);
		}
	}
	if (ok && Nav_Run("TA_Said()"))
	{
		FormatEx(text, maxlen, "%s; longest pair %.1f ms", s_sReply[4], worst);
	}
}

/** Did the ask since `fails` find no way? Keeps from where to where for the trial. */
int Nav_Failed(int fails, const float from[3], const float to[3])
{
	if (g_iNavFails == fails)
	{
		return 0;
	}
	g_vNoWay[0] = from;
	g_vNoWay[1] = to;
	return 1;
}

/**
 * May it run straight at the enemy in sight? Not after 5 seconds in one place: a fence stands between them, or its route
 * leads away from where the run leads to. A Heavy went to and fro like that on Orange Plaza (#1417).
 */
bool Nav_MayCharge(float stays, float &chargeAt)
{
	float now = GetGameTime();
	if (now < chargeAt)
	{
		return false;
	}
	if (stays < 5.0 || stays >= now) // since 0 = not measured yet
	{
		return true;
	}
	chargeAt = now + 8.0;
	g_iChargeOff++;
	return false;
}

/** It hangs on its way to the next point: its next routes go another way, if there is one. */
void Nav_Hangs(int client, const float from[3])
{
	int at = g_Route[client].at, len = g_Route[client].len;
	if (at >= len)
	{
		return;
	}
	float to[3], then[3];
	to = s_vPoint[client][at];
	then = s_vPoint[client][at + 1 < len ? at + 1 : at];
	char cmd[224];
	FormatEx(cmd, sizeof(cmd), "TA_Bad(%d, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f)", client,
		from[0], from[1], from[2], to[0], to[1], to[2], then[0], then[1], then[2]);
	if (Nav_Run(cmd))
	{
		g_iNavBad += StringToInt(s_sReply[4]);
	}
}

/** A new route from `from` to `goal`. False when there is none (or not this tick). */
bool Nav_Ask(int client, const float from[3], const float goal[3])
{
	float now = GetGameTime();
	int tick = GetGameTickCount();
	if (now < g_Route[client].nextAsk || s_iAskTick == tick || Nav_Areas() <= 0)
	{
		return false;
	}
	s_iAskTick = tick;
	g_Route[client].nextAsk = now + 1.0;
	g_Route[client].goal = goal;
	Nav_Forget(client);
	float safe = Nav_SafeDrop(client);

	char cmd[224];
	FormatEx(cmd, sizeof(cmd), "TA_Path(%d, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %d, %d, %.1f)", client,
		from[0], from[1], from[2], goal[0], goal[1], goal[2], GetClientTeam(client), NAV_POINTS, safe);
	s_hProf.Start();
	bool ok = Nav_Run(cmd);
	s_hProf.Stop();
	float ms = s_hProf.Time * 1000.0;
	g_iNavAsks++;
	g_flNavMs += ms;
	if (ms > g_flNavMaxMs)
	{
		g_flNavMaxMs = ms;
	}

	int at = 4, id, count, total, drop;
	if (ok)
	{
		at += StringToIntEx(s_sReply[at], id);
		at += StringToIntEx(s_sReply[at], count);
		at += StringToIntEx(s_sReply[at], total);
		at += StringToIntEx(s_sReply[at], drop);
		g_iNavAround += count > 0 && drop == 1 ? 1 : 0;
		g_iNavDrops += count > 0 && drop == 2 ? 1 : 0;
		g_iNavOff += count > 0 && drop >= 3 ? 1 : 0;
	}
	if (!ok || id != client || count < 1)
	{
		g_iNavFails++;
		g_Route[client].noWay[0] = ok ? total : -1;
		g_Route[client].noWay[1] = ok ? drop : -1;
		int shut;
		if (ok)
		{
			StringToIntEx(s_sReply[at], shut);
		}
		g_Route[client].noWay[2] = shut;
		g_Route[client].nextAsk = now + 2.0;
		g_Route[client].fails += ok && id == client ? 1 : 0;
		return false;
	}
	int n;
	for (; n < count && n < NAV_POINTS; n++)
	{
		for (int k = 0; k < 4; k++)
		{
			int value;
			int used = StringToIntEx(s_sReply[at], value);
			if (used < 1)
			{
				g_iNavFails++;
				return false;
			}
			at += used;
			if (k < 3)
			{
				s_vPoint[client][n][k] = float(value);
			}
			else
			{
				s_iHow[client][n] = value;
			}
		}
	}
	g_Route[client].len = n;
	g_Route[client].lid = drop == 5;
	g_Route[client].drop = safe;
	g_Route[client].around = drop;
	g_Route[client].fails = 0;
	g_Route[client].at = 0;
	return true;
}

/**
 * The point to walk to now and how to enter it (NAV_HOW_*); moves on along the
 * route. False when the route is done or there is none. A `loose` one hangs, and does not have to come as near.
 */
bool Nav_Next(int client, const float from[3], float point[3], int &how, bool loose)
{
	int len = g_Route[client].len;
	int at = g_Route[client].at;
	if (at > 0 && at < len && Nav_Below(client, at - 1, from) && s_vPoint[client][at][2] - from[2] > NAV_STEP
		&& (GetEntityFlags(client) & FL_ONGROUND) != 0)
	{
		at--; // it jumped, but stands below again: jump once more, and not into the side of the ramp (#1417)
	}
	while (at < len)
	{
		float dx = s_vPoint[client][at][0] - from[0], dy = s_vPoint[client][at][1] - from[1];
		float dz = s_vPoint[client][at][2] - from[2];
		float dist = dx * dx + dy * dy;
		if (dist > NAV_REACHED * NAV_REACHED || dz > 60.0 || Nav_Below(client, at, from))
		{
			break;
		}
		if (!loose && dist > NAV_EXACT * NAV_EXACT && at + 1 < len && !Nav_Clear(from, s_vPoint[client][at + 1]))
		{
			break;
		}
		at++;
	}
	g_Route[client].at = at;
	if (at >= len)
	{
		Nav_Forget(client); // nextAsk stays: one bot that asks every tick takes the turns of all the others
		return false;
	}
	point = s_vPoint[client][at];
	how = s_iHow[client][at];
	return true;
}

/** Is point `at` one to jump up to, and `from` still below it? */
static bool Nav_Below(int client, int at, const float from[3])
{
	return (s_iHow[client][at] & 15) == NAV_HOW_JUMP && s_vPoint[client][at][2] - from[2] > NAV_STEP;
}

/** Does the ground end close by in direction `dir` (level, length 1), with a fall that hurts this player? */
bool Nav_Edge(int client, const float from[3], const float dir[3])
{
	float at[3], low[3];
	at[0] = from[0] + dir[0] * 64.0;
	at[1] = from[1] + dir[1] * 64.0;
	at[2] = from[2] + 40.0; // above a stair or a ramp
	low = at;
	low[2] = from[2] - Nav_SafeDrop(client);
	TR_TraceRayFilter(at, low, MASK_PLAYERSOLID, RayType_EndPoint, Nav_NoPlayers);
	return !TR_DidHit();
}

/** Can a player walk straight from `from` to `to`? Other players do not count, stairs do. */
static bool Nav_Clear(const float from[3], const float to[3])
{
	static const float mins[3] = { -20.0, -20.0, 20.0 };
	static const float maxs[3] = { 20.0, 20.0, 60.0 };
	TR_TraceHullFilter(from, to, mins, maxs, MASK_PLAYERSOLID, Nav_NoPlayers);
	return !TR_DidHit();
}

static bool Nav_NoPlayers(int entity, int mask)
{
	return entity < 1 || entity > MaxClients;
}
