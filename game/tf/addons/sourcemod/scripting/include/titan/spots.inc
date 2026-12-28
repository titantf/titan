// Shared random spawn spot finder for every titan plugin (titantf/titan#948):
// supply and medal drops, side quests, legends, renown (renowntf/renown#281).
//
// Where a spot comes from, in order:
//   1. Nav mesh: a random walkable nav area, weighted by its size, read through
//      TF2's own VScript NavMesh API (a hidden logic_script per plugin runs
//      the script below). No memory offsets, no gamedata, nothing client-side.
//   2. Near a random active player: a short, clear step away from them.
//   3. Near a health or ammo pack: the map maker's own safe spots.
// Every candidate is then checked here: the player hull fits, there is ground
// below, it is not in water, a spawn room or a hurt trigger, it keeps clear of
// the map's objectives, alive players and the last spots, it is fair to both
// teams, and it is indoor or outdoor when asked.
//
// Use:
//   TitanSpotOptions opt;
//   opt.Init();            // 1 spot, the defaults below
//   opt.count = 3;
//   float spots[3][3];
//   TitanSpotSource src[3];
//   int n = TitanSpots_Find(spots, src, opt);
// A search during play that can wait a moment uses titan/spots/spread, which
// looks at a few candidates at a time.
// The staff command of the plugin that owns it calls TitanSpots_Show().
#if defined _titan_spots_included
 #endinput
#endif
#define _titan_spots_included

#include <sdktools>
#include <titan/common/entity>
#include <titan/common/tf2>

#define TITAN_SPOTS_MAX 16        // spots per call
#define TITAN_SPOTS_NAV_BATCH 32  // nav candidates per script call
#define TITAN_SPOTS_RECENT 8      // last spots kept apart from new ones
#define TITAN_SPOTS_OBJECTIVES 48

enum TitanSpotSide
{
	TitanSpotSide_Any = 0,
	TitanSpotSide_Fair, // neither team's spawn is much nearer (default; MvM counts as Any)
	TitanSpotSide_Red,  // nearer RED's spawn
	TitanSpotSide_Blue, // nearer BLU's spawn
}

enum TitanSpotCover
{
	TitanSpotCover_Any = 0,
	TitanSpotCover_Indoor,  // a roof above
	TitanSpotCover_Outdoor, // open sky above
}

enum TitanSpotSource
{
	TitanSpotSource_None = 0,
	TitanSpotSource_Nav,
	TitanSpotSource_Player,
	TitanSpotSource_Item,
}

// Why candidates were turned down (log counters, untagged so they index arrays).
enum
{
	TitanSpotReject_Ground = 0,
	TitanSpotReject_Hull,
	TitanSpotReject_Water,
	TitanSpotReject_SpawnRoom,
	TitanSpotReject_Hurt,
	TitanSpotReject_Objective,
	TitanSpotReject_Player,
	TitanSpotReject_Spacing,
	TitanSpotReject_Side,
	TitanSpotReject_Cover,
	TitanSpotReject_Unreachable, // a fallback spot players cannot walk to (#1309)
	TitanSpotReject_Count,
}

enum struct TitanSpotOptions
{
	int count;            // spots wanted (1..TITAN_SPOTS_MAX)
	float minSpacing;     // apart from each other and from this plugin's last spots
	float playerClear;    // apart from alive players (MvM robots do not count)
	float objectiveClear; // apart from points, flags, capture zones, carts, bombs and tanks
	TitanSpotSide side;
	TitanSpotCover cover;
	int maxTries;         // candidates tried per source
	bool remember;        // keep the spots so the next call stays apart from them
	float hullRadius;     // the hull that must fit on the spot: a player's by default,
	float hullHeight;     // bigger for bosses (#1309)

	void Init()
	{
		this.hullRadius = 24.0;
		this.hullHeight = 82.0;
		this.count = 1;
		this.minSpacing = 512.0;
		this.playerClear = 192.0;
		this.objectiveClear = 384.0;
		this.side = TitanSpotSide_Fair;
		this.cover = TitanSpotCover_Any;
		this.maxTries = 64;
		this.remember = true;
	}
}

// Per plugin (each plugin compiles its own copy).
stock int g_iTitanSpotsScript = INVALID_ENT_REFERENCE;
stock int g_iTitanSpotsNavAreas = -1;   // nav areas on the map, -1 when the script did not answer
stock int g_iTitanSpotsNavUsable = -1;  // after the area filter
stock int g_iTitanSpotsWalk = -1;       // the walk from the spawns (#1309): 0 running, 1 used, 2 not trusted, -1 no answer
stock int g_iTitanSpotsFenced;          // usable nav areas the walk left out (behind fences, player clips)
stock int g_iTitanSpotsRejects[TitanSpotReject_Count];
stock float g_flTitanSpotsRecent[TITAN_SPOTS_RECENT][3];
stock int g_iTitanSpotsRecentCount;
stock int g_iTitanSpotsRecentNext;
stock float g_flTitanSpotsObjectives[TITAN_SPOTS_OBJECTIVES][3];
stock int g_iTitanSpotsObjectiveCount;
stock float g_flTitanSpotsSpawn[2][3]; // RED, BLU spawn centres
stock bool g_bTitanSpotsSpawn[2];

// Nav attributes from Constants.FTFNavAttributeType: BLOCKED 1, SPAWN_ROOM_RED 2,
// SPAWN_ROOM_BLUE 4, SPAWN_ROOM_EXIT 8, CONTROL_POINT 64, BLUE_SETUP_GATE 2048,
// RED_SETUP_GATE 4096, NO_SPAWNING 33554432. Areas under 40 units a side are
// skipped (stairs, ledges); the hull check below has the last word. Areas no
// team can walk to from its spawn are skipped too (closed-off rooms, roofs and
// ledges out of bounds: titantf/titan#971), unless the map's nav has no
// reachability at all. In MvM only RED (the players) counts, so areas only the
// robots reach (robot spawn ledges, drop-downs, behind robot-only doors) are
// skipped too, unless the nav has no RED reachability.
// Once the walk from the spawns is done (titan/spots/reach, #1309) only the
// areas it reached are used: nav areas behind fences and player clips are out.
// Areas the mapper marked AVOID (128) or NO_HOSTAGES (2048) are out too. When
// the walk reached under a fifth of the usable floor (seeds or traces gone
// wrong on an odd map) it is not trusted and the old filter stays, logged.
// Going through all areas takes long, so the list is in the root table like the
// walk: the first plugin that needs it on a map builds it for all (#4293).
stock const char TITAN_SPOTS_SCRIPT[] =
	"tsBad <- 1 | 2 | 4 | 8 | 64 | 2048 | 4096 | 33554432\n"
... "function TitanSpots_Cache() {\n"
... "	local f = TitanSpots_ReachState()\n"
... "	local c = (\"tsList\" in getroottable()) && ::tsList.map == GetMapName() ? ::tsList : null\n"
... "	if (c == null || (c.walk == 0 && f != null && f.done)) {\n"
... "		c = TitanSpots_Build()\n"
... "		if (c.all > 0) ::tsList <- c\n"
... "	}\n"
... "	return c\n"
... "}\n"
... "function TitanSpots_Build() {\n"
... "	local all = {}\n"
... "	NavMesh.GetAllAreas(all)\n"
... "	local f = TitanSpots_ReachState(), walk = 0\n"
... "	if (f != null && f.done)\n"
... "		walk = f.ok && f.trusted != false ? 1 : 2\n"
... "	local list = [], cw = [], total = 0.0, red = false, reach = false\n"
... "	local wlist = [], wcw = [], wtotal = 0.0\n"
... "	foreach (k, a in all) {\n"
... "		if (a.IsReachableByTeam(2)) {\n"
... "			red = true\n"
... "			break\n"
... "		}\n"
... "		if (a.IsReachableByTeam(3))\n"
... "			reach = true\n"
... "	}\n"
... "	reach = reach || red\n"
... "	local redOnly = red && IsMannVsMachineMode()\n"
... "	foreach (k, a in all) {\n"
... "		local x = a.GetSizeX(), y = a.GetSizeY()\n"
... "		if (x < 40 || y < 40 || a.HasAttributeTF(tsBad) || a.HasAttributes(128 | 2048) || a.IsDamaging() || a.IsUnderwater())\n"
... "			continue\n"
... "		if (redOnly && !a.IsReachableByTeam(2))\n"
... "			continue\n"
... "		if (reach && !a.IsReachableByTeam(2) && !a.IsReachableByTeam(3))\n"
... "			continue\n"
... "		total += x * y\n"
... "		list.append(a)\n"
... "		cw.append(total)\n"
... "		if (walk == 1 && (a.GetID() in f.seen)) {\n"
... "			wtotal += x * y\n"
... "			wlist.append(a)\n"
... "			wcw.append(wtotal)\n"
... "		}\n"
... "	}\n"
... "	if (walk == 1 && f.trusted == null)\n"
... "		f.trusted = wtotal >= total * 0.2\n"
... "	if (walk == 1 && !f.trusted)\n"
... "		walk = 2\n"
... "	local cut = 0\n"
... "	if (walk == 1) {\n"
... "		cut = list.len() - wlist.len()\n"
... "		list = wlist\n"
... "		cw = wcw\n"
... "		total = wtotal\n"
... "	}\n"
... "	return { map = GetMapName(), list = list, cw = cw, total = total, all = all.len(), reach = reach, walk = walk, cut = cut }\n"
... "}\n"
... "function TitanSpots_Pick(n) {\n"
... "	local c = TitanSpots_Cache(), s = \"\", got = 0\n"
... "	for (local t = 0; got < n && t < n * 4 && c.total > 0; t++) {\n"
... "		local r = RandomFloat(0, c.total), lo = 0, hi = c.cw.len() - 1\n"
... "		while (lo < hi) {\n"
... "			local m = (lo + hi) / 2\n"
... "			if (c.cw[m] < r) lo = m + 1\n"
... "			else hi = m\n"
... "		}\n"
... "		local a = c.list[lo]\n"
... "		if (a.HasAttributeTF(tsBad) || a.IsBlocked(-2, false))\n"
... "			continue\n"
... "		local p = a.FindRandomSpot()\n"
... "		s += format(\";%.0f %.0f %.0f\", p.x, p.y, p.z)\n"
... "		got++\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", format(\"ts %d %d %d %d\", c.all, c.list.len(), c.walk, c.cut) + s)\n"
... "}\n"
... "function TitanSpots_At(x, y, z) {\n"
... "	local c = TitanSpots_Cache(), f = TitanSpots_ReachState()\n"
... "	local p = Vector(x, y, z), r = \"ok\"\n"
... "	local a = NavMesh.GetNavArea(p, 96.0)\n"
... "	if (a == null)\n"
... "		a = NavMesh.GetNearestNavArea(p, 128.0, false, true)\n"
... "	if (c.all == 0)\n"
... "		r = \"nonav\"\n"
... "	else if (a == null)\n"
... "		r = \"off\"\n"
... "	else if (a.HasAttributeTF(2 | 4))\n"
... "		r = \"room\"\n"
... "	else if (c.reach && !a.IsReachableByTeam(2) && !a.IsReachableByTeam(3))\n"
... "		r = \"unreachable\"\n"
... "	else if (c.walk == 1 && f != null && !(a.GetID() in f.seen))\n"
... "		r = \"fenced\"\n"
... "	self.KeyValueFromString(\"targetname\", \"tsa \" + r)\n"
... "}\n";

#include <titan/spots/check>
#include <titan/spots/reach>

/** The plugin's script entity, created on first use each map; -1 when it cannot be made. */
stock int TitanSpots_Script()
{
	int ent = EntRefToEntIndex(g_iTitanSpotsScript);
	if (ent != INVALID_ENT_REFERENCE && ent != 0)
	{
		return ent;
	}
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	ent = CreateEntityByName("logic_script");
	if (!Titan_IsValidServerEnt(ent))
	{
		return -1;
	}
	DispatchKeyValue(ent, "targetname", "titan_spots");
	DispatchSpawn(ent);
	SetVariantString(TITAN_SPOTS_SCRIPT);
	AcceptEntityInput(ent, "RunScriptCode");
	SetVariantString(TITAN_SPOTS_REACH_SCRIPT);
	AcceptEntityInput(ent, "RunScriptCode");
	g_iTitanSpotsScript = EntIndexToEntRef(ent);
	return ent;
}

/** OnPluginEnd: remove the script entity so a reload does not leave one behind. */
stock void TitanSpots_Cleanup()
{
	int ent = EntRefToEntIndex(g_iTitanSpotsScript);
	if (ent != INVALID_ENT_REFERENCE && ent != 0)
	{
		RemoveEntity(ent);
	}
	g_iTitanSpotsScript = INVALID_ENT_REFERENCE;
}

/** Up to `max` random nav spots (size-weighted). 0 when the map has no nav mesh or VScript is off. */
stock int TitanSpots_NavCandidates(float out[][3], int max)
{
	int ent = TitanSpots_Script();
	if (ent == -1)
	{
		return 0;
	}
	char reply[2048];
	char cmd[40];
	DispatchKeyValue(ent, "targetname", "");
	FormatEx(cmd, sizeof(cmd), "TitanSpots_Pick(%d)", max);
	SetVariantString(cmd);
	AcceptEntityInput(ent, "RunScriptCode"); // runs now, in this frame
	GetEntPropString(ent, Prop_Data, "m_iName", reply, sizeof(reply));
	char parts[TITAN_SPOTS_NAV_BATCH + 1][40];
	int count = ExplodeString(reply, ";", parts, sizeof(parts), sizeof(parts[]));
	char head[5][12];
	if (count < 1 || ExplodeString(parts[0], " ", head, sizeof(head), sizeof(head[])) != 5 || !StrEqual(head[0], "ts"))
	{
		g_iTitanSpotsNavAreas = -1;
		g_iTitanSpotsNavUsable = -1;
		g_iTitanSpotsWalk = -1;
		return 0;
	}
	g_iTitanSpotsNavAreas = StringToInt(head[1]);
	g_iTitanSpotsNavUsable = StringToInt(head[2]);
	g_iTitanSpotsWalk = StringToInt(head[3]);
	g_iTitanSpotsFenced = StringToInt(head[4]);
	int n = 0;
	char xyz[3][14];
	for (int i = 1; i < count && n < max; i++)
	{
		if (ExplodeString(parts[i], " ", xyz, sizeof(xyz), sizeof(xyz[])) != 3)
		{
			continue;
		}
		out[n][0] = StringToFloat(xyz[0]);
		out[n][1] = StringToFloat(xyz[1]);
		out[n][2] = StringToFloat(xyz[2]);
		n++;
	}
	return n;
}

/**
 * Up to opt.count checked spots in `spots` (floor points), each with where it
 * came from in `sources`. Returns how many it found (0..opt.count).
 */
stock int TitanSpots_Find(float spots[][3], TitanSpotSource[] sources, const TitanSpotOptions opt)
{
	int want = opt.count < 1 ? 1 : (opt.count > TITAN_SPOTS_MAX ? TITAN_SPOTS_MAX : opt.count);
	TitanSpots_ClearRejects();
	TitanSpots_ReadMap();
	int found = 0;
	float cand[TITAN_SPOTS_NAV_BATCH][3];
	float spot[3];
	for (int tried = 0; found < want && tried < opt.maxTries; )
	{
		int n = TitanSpots_NavCandidates(cand, TITAN_SPOTS_NAV_BATCH);
		if (n == 0)
		{
			break;
		}
		for (int i = 0; i < n && found < want && tried < opt.maxTries; i++, tried++)
		{
			if (TitanSpots_Check(cand[i], opt, spots, found, spot))
			{
				spots[found] = spot;
				sources[found++] = TitanSpotSource_Nav;
			}
		}
	}
	// Nobody moves during one search, so who and what to start from is read once, not on every try (#2204).
	float from[3], pos[3];
	int list[TITAN_SPOTS_STARTS];
	int starts = found < want ? TitanSpots_ListPlayers(list) : 0;
	for (int tried = 0; starts > 0 && found < want && tried < opt.maxTries; tried++)
	{
		GetClientAbsOrigin(list[GetRandomInt(0, starts - 1)], from);
		if (TitanSpots_Walk(from, pos) && TitanSpots_Check(pos, opt, spots, found, spot) && TitanSpots_Reachable(spot))
		{
			spots[found] = spot;
			sources[found++] = TitanSpotSource_Player;
		}
	}
	starts = found < want ? TitanSpots_ListPacks(list) : 0;
	for (int tried = 0; starts > 0 && found < want && tried < opt.maxTries; tried++)
	{
		GetEntPropVector(list[GetRandomInt(0, starts - 1)], Prop_Data, "m_vecAbsOrigin", from);
		if (TitanSpots_Walk(from, pos) && TitanSpots_Check(pos, opt, spots, found, spot) && TitanSpots_Reachable(spot))
		{
			spots[found] = spot;
			sources[found++] = TitanSpotSource_Item;
		}
	}
	if (opt.remember)
	{
		TitanSpots_Remember(spots, found);
	}
	return found;
}

/** The next searches keep away from these. */
stock void TitanSpots_Remember(const float spots[][3], int found)
{
	for (int i = 0; i < found; i++)
	{
		g_flTitanSpotsRecent[g_iTitanSpotsRecentNext] = spots[i];
		g_iTitanSpotsRecentNext = (g_iTitanSpotsRecentNext + 1) % TITAN_SPOTS_RECENT;
		if (g_iTitanSpotsRecentCount < TITAN_SPOTS_RECENT)
		{
			g_iTitanSpotsRecentCount++;
		}
	}
}

stock void TitanSpots_ClearRejects()
{
	for (int r = 0; r < TitanSpotReject_Count; r++)
	{
		g_iTitanSpotsRejects[r] = 0;
	}
}

/** Map start: forget the last map's spots (the script entity is recreated on its own). */
stock void TitanSpots_OnMapStart()
{
	g_iTitanSpotsRecentCount = 0;
	g_iTitanSpotsRecentNext = 0;
	g_iTitanSpotsScript = INVALID_ENT_REFERENCE;
	g_iTitanSpotsNavAreas = -1;
	g_iTitanSpotsNavUsable = -1;
	g_iTitanSpotsWalk = -1;
	g_iTitanSpotsFenced = 0;
	TitanSpots_ReachOnMapStart();
}

stock void TitanSpots_SourceName(TitanSpotSource source, char[] name, int size)
{
	static const char names[][] = { "none", "nav", "player", "item" };
	strcopy(name, size, names[view_as<int>(source)]);
}

/** One log line: map, nav areas, sources used and why candidates were turned down. */
stock void TitanSpots_Summary(const char[] who, int found, int want, const TitanSpotSource[] sources, char[] out, int size)
{
	static const char reasons[][] = { "ground", "hull", "water", "spawnroom", "hurt", "objective", "player", "spacing", "side", "cover", "unreachable" };
	char map[64], src[16];
	GetCurrentMap(map, sizeof(map));
	int bySource[4];
	for (int i = 0; i < found; i++)
	{
		bySource[view_as<int>(sources[i])]++;
	}
	FormatEx(out, size, "spots %s map=%s found=%d/%d nav=%d player=%d item=%d navAreas=%d usable=%d walk=%d fenced=%d rejects:", who, map, found, want,
		bySource[1], bySource[2], bySource[3], g_iTitanSpotsNavAreas, g_iTitanSpotsNavUsable, g_iTitanSpotsWalk, g_iTitanSpotsFenced);
	for (int r = 0; r < sizeof(reasons); r++)
	{
		if (g_iTitanSpotsRejects[r] > 0)
		{
			FormatEx(src, sizeof(src), " %s=%d", reasons[r], g_iTitanSpotsRejects[r]);
			StrCat(out, size, src);
		}
	}
}

/** Staff view: a ring and a post on each spot for `client` (green nav, yellow player, orange pack), 20 s. */
stock void TitanSpots_Show(int client, const float spots[][3], const TitanSpotSource[] sources, int count)
{
	static const int colors[][4] = { { 255, 255, 255, 255 }, { 60, 220, 90, 255 }, { 250, 210, 40, 255 }, { 250, 130, 30, 255 } };
	int beam = PrecacheModel("materials/sprites/laserbeam.vmt", true);
	for (int i = 0; i < count; i++)
	{
		float base[3], top[3];
		base = spots[i];
		base[2] += 6.0;
		top = spots[i];
		top[2] += 160.0;
		int c = view_as<int>(sources[i]);
		TE_SetupBeamRingPoint(base, 24.0, 64.0, beam, 0, 0, 10, 20.0, 4.0, 0.0, colors[c], 0, 0);
		TE_SendToClient(client);
		TE_SetupBeamPoints(base, top, beam, 0, 0, 10, 20.0, 3.0, 3.0, 0, 0.0, colors[c], 0);
		TE_SendToClient(client);
	}
}

// Robot path spots and the spawn room self check (#1272, #1265).
#include <titan/spots/path>
