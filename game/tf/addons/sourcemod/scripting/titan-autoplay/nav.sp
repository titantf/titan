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
#define NAV_HOW_LADDER_UP 4   // NavTraverseType: how a route enters an area
#define NAV_HOW_LADDER_DOWN 5
#define NAV_HOW_JUMP 6
#define NAV_HOW_CROUCH 16     // ours, added: the area is crouch only

static const char NAV_SCRIPT[] =
	"function TA_Send(s) { SendGlobalGameEvent(taEvent, { text = s }) }\n"
... "function TA_Area(p) {\n"
... "	local a = NavMesh.GetNavArea(p + Vector(0, 0, 16), 160.0)\n"
... "	return a != null ? a : NavMesh.GetNearestNavArea(p, 700.0, false, false)\n"
... "}\n"
... "function TA_Mid(v, lo, hi) {\n"
... "	if (hi - lo < 50) return (lo + hi) / 2\n"
... "	return v < lo + 25 ? lo + 25 : (v > hi - 25 ? hi - 25 : v)\n"
... "}\n"
... "function TA_Portal(a, b, p) {\n"
... "	local ac = a.GetCenter(), bc = b.GetCenter()\n"
... "	local ax = a.GetSizeX() / 2, ay = a.GetSizeY() / 2, bx = b.GetSizeX() / 2, by = b.GetSizeY() / 2\n"
... "	local x0 = ac.x - ax > bc.x - bx ? ac.x - ax : bc.x - bx, x1 = ac.x + ax < bc.x + bx ? ac.x + ax : bc.x + bx\n"
... "	local y0 = ac.y - ay > bc.y - by ? ac.y - ay : bc.y - by, y1 = ac.y + ay < bc.y + by ? ac.y + ay : bc.y + by\n"
... "	local r = Vector(TA_Mid(p.x, x0, x1), TA_Mid(p.y, y0, y1), 0)\n"
... "	r.z = b.GetZ(r)\n"
... "	return r\n"
... "}\n"
... "function TA_Path(id, sx, sy, sz, gx, gy, gz, team, most) {\n"
... "	local s = Vector(sx, sy, sz), g = Vector(gx, gy, gz)\n"
... "	local a = TA_Area(s), b = TA_Area(g)\n"
... "	if (a == null || b == null) { TA_Send(\"tap \" + id + \" -1 0\"); return }\n"
... "	local out = \"\", n = 0, total = 0, prev = a, pos = s\n"
... "	if (a != b) {\n"
... "		local t = {}\n"
... "		if (!NavMesh.GetNavAreasFromBuildPath(a, b, g, 0.0, team, false, t) || !(\"area0\" in t)) {\n"
... "			TA_Send(\"tap \" + id + \" 0 0\")\n"
... "			return\n"
... "		}\n"
... "		total = t.len()\n"
... "		for (local i = total - 1; i >= 0 && n < most; i--) {\n"
... "			local c = t[\"area\" + i], how = c.GetParentHow(), p = TA_Portal(prev, c, pos)\n"
... "			if (how < 4) how = p.z - prev.GetZ(p) > 18 ? 6 : 0\n"
... "			if (c.HasAttributes(1)) how = how | 16\n"
... "			out += format(\" %d %d %d %d\", p.x.tointeger(), p.y.tointeger(), p.z.tointeger(), how)\n"
... "			n++\n"
... "			prev = c\n"
... "			pos = p\n"
... "		}\n"
... "	}\n"
... "	if (n < most) {\n"
... "		out += format(\" %d %d %d 0\", gx.tointeger(), gy.tointeger(), gz.tointeger())\n"
... "		n++\n"
... "	}\n"
... "	TA_Send(\"tap \" + id + \" \" + n + \" \" + (total + 1) + out)\n"
... "}\n"
... "function TA_Count() {\n"
... "	local all = {}\n"
... "	NavMesh.GetAllAreas(all)\n"
... "	TA_Send(\"tac 0 \" + all.len() + \" 0\")\n"
... "}\n";

enum struct NavRoute
{
	int len;       // points in use, 0 = no route
	int at;        // the point walked to now
	bool cut;      // the route goes on after the last point
	float goal[3]; // where it leads
	float nextAsk; // no new route before this time
	int fails;     // answers in a row that there is no way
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
float g_flNavMs;
float g_flNavMaxMs;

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
	g_Route[client].cut = false;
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

	char cmd[192];
	FormatEx(cmd, sizeof(cmd), "TA_Path(%d, %.1f, %.1f, %.1f, %.1f, %.1f, %.1f, %d, %d)", client,
		from[0], from[1], from[2], goal[0], goal[1], goal[2], GetClientTeam(client), NAV_POINTS);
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

	int at = 4, id, count, total;
	if (ok)
	{
		at += StringToIntEx(s_sReply[at], id);
		at += StringToIntEx(s_sReply[at], count);
		at += StringToIntEx(s_sReply[at], total);
	}
	if (!ok || id != client || count < 1)
	{
		g_iNavFails++;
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
	g_Route[client].fails = 0;
	g_Route[client].at = 0;
	g_Route[client].cut = total > n;
	return true;
}

/**
 * The point to walk to now and how to enter it (NAV_HOW_*); moves on along the
 * route. False when the route is done or there is none.
 */
bool Nav_Next(int client, const float from[3], float point[3], int &how)
{
	int len = g_Route[client].len;
	int at = g_Route[client].at;
	while (at < len)
	{
		float dx = s_vPoint[client][at][0] - from[0], dy = s_vPoint[client][at][1] - from[1];
		float dz = s_vPoint[client][at][2] - from[2];
		if (dx * dx + dy * dy > NAV_REACHED * NAV_REACHED || dz > 60.0)
		{
			break;
		}
		at++;
	}
	g_Route[client].at = at;
	if (at >= len)
	{
		if (g_Route[client].cut)
		{
			g_Route[client].nextAsk = 0.0;
		}
		Nav_Forget(client);
		return false;
	}
	point = s_vPoint[client][at];
	how = s_iHow[client][at];
	return true;
}
