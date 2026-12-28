// titan-mvm: nav fixes for robot spawns (#1543). At Estate's side building the shortest way out of
// the robot spawn leads through a nav area of 25 by 25 units in the corner between the wall and a
// brick pillar, where big robots do not fit. The wide opening right beside it leads to the same
// place, so robots are no longer sent through the corner. In every mission of the map.
//
// On Skullcove the robots of the right spawn drop off a ledge (#4173). Its corner between the wall and
// the edge is a nav area of 25 by 25 units on the shortest way down, and a giant of size 1.9 stops
// against the wall at 691 3768, short of it. Two more ways off the ledge have no room for a big robot
// to drop. Those three ways go; the way in the middle fits every size and leads to the same place.
//
// On Hellburg the tower at the pit has a way out through its small west window (#4182). The window is
// 64 units wide and a giant 84, so a giant that was in the tower stopped there. That way goes; the
// tower keeps its other ways out.
//
// On Rottenburg's night and rainy versions the robots of the side spawn drop off a ledge (#4212). Its
// corner beside the clip wall is a nav area of 25 by 50 units, and its middle is 32 units from that wall:
// a robot of size 1.5 or more stops there. That way down goes; the wide drop right beside it stays.
//
// On Powerplant a doorway on the way to the hatch is 156 units high and the floor rises behind it
// (#4225). A giant of size 1.9 stops under its lintel. The ways into the doorway go, and the tight cut
// around the wall corner beside it; the wide opening there fits every size and leads to the same place.
//
// On Copper the nav leads over the sill of a barred window (#4226). Each half of it is 40 units wide
// and the smallest normal robot 48. The ways onto the sill go; both sides keep their other ways.
//
// On Uproar a solid crate that the nav does not know stands in the corner of a nav area, right in front of
// the way out of it (#4580). Robots of every size aim for a point behind the crate and stop. That way goes, in
// both directions; the open way beside the crate leads to the same place.
//
// navfix-doors.sp puts the doors of RED's spawn right (#4211), navfix-giants.sp keeps giants out of a low
// tunnel (#4581).
//
// titan-mvm.sp calls NavFix_OnMapInit (navfix-doors.sp) and NavFix_OnMapStart.

#include "titan-mvm/navfix-giants.sp"
#include "titan-mvm/navfix-doors.sp"

#define NAVFIX_DELAY 5.0 // the nav mesh and the map's entities are in by then

// The corner is found by its place and its size, so another version of the map with another nav is
// left as it is. "tsn <ways into the corner that are gone>", -1 when the corner is not there.
static const char NAVFIX_ESTATE[] =
	"function TitanNavFix_Estate() {\n"
... "	local corner = NavMesh.GetNavArea(Vector(-2612, -1037, 370), 64.0), cut = -1\n"
... "	if (corner != null && corner.GetSizeX() <= 30 && corner.GetSizeY() <= 30) {\n"
... "		cut = 0\n"
... "		foreach (p in [Vector(-2700, -1100, 370), Vector(-2600, -1110, 370)]) {\n"
... "			local a = NavMesh.GetNavArea(p, 64.0)\n"
... "			if (a != null && a != corner && a.IsConnected(corner, 4)) {\n"
... "				a.Disconnect(corner)\n"
... "				if (!a.IsConnected(corner, 4))\n"
... "					cut++\n"
... "			}\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Estate()\n";

// "tsn <ways that are gone>", -1 when the ledge and its corner are not there.
static const char NAVFIX_SKULLCOVE[] =
	"function TitanNavFix_Skullcove() {\n"
... "	local ledge = NavMesh.GetNavArea(Vector(700, 3787, 330), 64.0), middle = NavMesh.GetNavArea(Vector(712, 3737, 330), 64.0)\n"
... "	local corner = NavMesh.GetNavArea(Vector(662, 3787, 330), 64.0), cut = -1\n"
... "	if (ledge != null && middle != null && corner != null && ledge != middle && ledge != corner\n"
... "		&& corner.GetSizeX() <= 30 && corner.GetSizeY() <= 30 && ledge.IsConnected(middle, 4)) {\n"
... "		cut = 0\n"
... "		local below = NavMesh.GetNavArea(Vector(662, 3712, 200), 64.0), side = NavMesh.GetNavArea(Vector(675, 3675, 200), 64.0)\n"
... "		foreach (w in [[ledge, corner], [ledge, below], [middle, side]]) {\n"
... "			if (w[1] != null && w[0] != w[1] && w[0].IsConnected(w[1], 4)) {\n"
... "				w[0].Disconnect(w[1])\n"
... "				if (!w[0].IsConnected(w[1], 4))\n"
... "					cut++\n"
... "			}\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Skullcove()\n";

// "tsn <ways that are gone>", -1 when the tower and its window are not there.
static const char NAVFIX_HELLBURG[] =
	"function TitanNavFix_Hellburg() {\n"
... "	local tower = NavMesh.GetNavArea(Vector(1362, 900, -200), 64.0), window = NavMesh.GetNavArea(Vector(1287, 962, -165), 64.0)\n"
... "	local inside = NavMesh.GetNavArea(Vector(1500, 1000, -200), 64.0), cut = -1\n"
... "	if (tower != null && window != null && inside != null && tower != window && tower != inside && window != inside\n"
... "		&& window.GetSizeX() <= 30 && window.GetSizeY() <= 30 && tower.IsConnected(inside, 4)) {\n"
... "		cut = 0\n"
... "		if (tower.IsConnected(window, 4)) {\n"
... "			tower.Disconnect(window)\n"
... "			if (!tower.IsConnected(window, 4))\n"
... "				cut++\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Hellburg()\n";

// "tsn <ways that are gone>", -1 when the ledge has no such corner (TF2's own Rottenburg).
static const char NAVFIX_ROTTENBURG[] =
	"function TitanNavFix_Rottenburg() {\n"
... "	local ledge = NavMesh.GetNavArea(Vector(450, -2512, -120), 64.0), under = NavMesh.GetNavArea(Vector(450, -2400, -250), 64.0)\n"
... "	local corner = NavMesh.GetNavArea(Vector(512, -2475, -130), 64.0), below = NavMesh.GetNavArea(Vector(512, -2412, -250), 64.0), cut = -1\n"
... "	if (ledge != null && under != null && corner != null && below != null && corner != ledge && corner != below && below != under\n"
... "		&& corner.GetSizeX() <= 30 && ledge.IsConnected(under, 4)) {\n"
... "		cut = 0\n"
... "		if (corner.IsConnected(below, 4)) {\n"
... "			corner.Disconnect(below)\n"
... "			if (!corner.IsConnected(below, 4))\n"
... "				cut++\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Rottenburg()\n";

// "tsn <ways that are gone>", -1 when the doorway or the opening beside it is not there.
static const char NAVFIX_POWERPLANT[] =
	"function TitanNavFix_Powerplant() {\n"
... "	local door = NavMesh.GetNavArea(Vector(-200, 500, -20), 64.0), north = NavMesh.GetNavArea(Vector(-100, 675, -20), 64.0)\n"
... "	local south = NavMesh.GetNavArea(Vector(-238, 438, -20), 64.0), east = NavMesh.GetNavArea(Vector(-112, 438, -18), 64.0)\n"
... "	local beside = NavMesh.GetNavArea(Vector(-275, 575, -20), 64.0), yard = NavMesh.GetNavArea(Vector(-325, 538, -20), 64.0)\n"
... "	local corner = NavMesh.GetNavArea(Vector(-312, 462, -20), 64.0), wide = NavMesh.GetNavArea(Vector(-338, 462, -20), 64.0)\n"
... "	local cut = -1, all = true\n"
... "	foreach (a in [door, north, south, east, beside, yard, corner, wide]) {\n"
... "		if (a == null)\n"
... "			all = false\n"
... "	}\n"
... "	if (all && door.GetSizeX() <= 110 && door.GetSizeY() <= 60 && north.IsConnected(beside, 4)\n"
... "		&& beside.IsConnected(yard, 4) && yard.IsConnected(wide, 4) && wide.IsConnected(corner, 4) && corner.IsConnected(south, 4)) {\n"
... "		cut = 0\n"
... "		foreach (w in [[north, door], [south, door], [east, door], [yard, corner], [corner, yard]]) {\n"
... "			if (w[0] != w[1] && w[0].IsConnected(w[1], 4)) {\n"
... "				w[0].Disconnect(w[1])\n"
... "				if (!w[0].IsConnected(w[1], 4))\n"
... "					cut++\n"
... "			}\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Powerplant()\n";

// "tsn <ways that are gone>", -1 when the window sill is not there.
static const char NAVFIX_COPPER[] =
	"function TitanNavFix_Copper() {\n"
... "	local sill = NavMesh.GetNavArea(Vector(-2438, -2100, 430), 64.0), cut = -1\n"
... "	if (sill != null && sill.GetSizeX() <= 30 && sill.GetSizeY() <= 60) {\n"
... "		cut = 0\n"
... "		foreach (p in [Vector(-2475, -2100, 430), Vector(-2375, -2088, 360)]) {\n"
... "			local a = NavMesh.GetNavArea(p, 64.0)\n"
... "			if (a != null && a != sill && a.IsConnected(sill, 4)) {\n"
... "				a.Disconnect(sill)\n"
... "				if (!a.IsConnected(sill, 4))\n"
... "					cut++\n"
... "			}\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Copper()\n";

// "tsn <ways that are gone>", -1 when the crate's area or the open way beside it is not there.
static const char NAVFIX_UPROAR[] =
	"function TitanNavFix_Uproar() {\n"
... "	local crate = NavMesh.GetNavArea(Vector(-5250, 400, 70), 64.0), behind = NavMesh.GetNavArea(Vector(-5038, 288, 70), 64.0)\n"
... "	local open = NavMesh.GetNavArea(Vector(-5375, -12, 70), 64.0), cut = -1\n"
... "	if (crate != null && behind != null && open != null && crate != behind && crate != open && open != behind\n"
... "		&& crate.GetSizeX() <= 210 && crate.GetSizeY() <= 210 && crate.IsConnected(open, 4) && open.IsConnected(crate, 4)\n"
... "		&& open.IsConnected(behind, 4) && behind.IsConnected(open, 4)) {\n"
... "		cut = 0\n"
... "		foreach (w in [[crate, behind], [behind, crate]]) {\n"
... "			if (w[0].IsConnected(w[1], 4)) {\n"
... "				w[0].Disconnect(w[1])\n"
... "				if (!w[0].IsConnected(w[1], 4))\n"
... "					cut++\n"
... "			}\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Uproar()\n";

void NavFix_OnMapStart()
{
	NavFix_GiantsOnMapStart();
	if (Mvm_MapContains("mvm_estate"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFix, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Mvm_MapContains("mvm_skullcove"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFixSkullcove, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Mvm_MapContains("mvm_hellburg"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFixHellburg, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Mvm_MapContains("mvm_rottenburg"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFixRottenburg, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Mvm_MapContains("mvm_powerplant"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFixPowerplant, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Mvm_MapContains("mvm_copper"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFixCopper, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Mvm_MapContains("mvm_uproar"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFixUproar, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_NavFix(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_ESTATE, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Estate spawn corner not checked, the map script did not answer (#1543)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Estate spawn corner not found in this map's nav, nothing changed (#1543)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Estate spawn corner closed to robots, %d ways in removed (#1543)", cut);
	return Plugin_Stop;
}

public Action Timer_NavFixSkullcove(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_SKULLCOVE, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Skullcove ledge corner not checked, the map script did not answer (#4173)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Skullcove ledge corner not found in this map's nav, nothing changed (#4173)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Skullcove ledge corner closed to robots, %d ways in removed (#4173)", cut);
	return Plugin_Stop;
}

public Action Timer_NavFixHellburg(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_HELLBURG, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Hellburg tower window not checked, the map script did not answer (#4182)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Hellburg tower window not found in this map's nav, nothing changed (#4182)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Hellburg tower window closed to robots, %d way out removed (#4182)", cut);
	return Plugin_Stop;
}

public Action Timer_NavFixRottenburg(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_ROTTENBURG, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Rottenburg ledge corner not checked, the map script did not answer (#4212)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Rottenburg ledge corner not found in this map's nav, nothing changed (#4212)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Rottenburg ledge corner closed to robots, %d way down removed (#4212)", cut);
	return Plugin_Stop;
}

public Action Timer_NavFixPowerplant(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_POWERPLANT, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Powerplant doorway not checked, the map script did not answer (#4225)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Powerplant doorway not found in this map's nav, nothing changed (#4225)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Powerplant doorway closed to robots, %d ways removed (#4225)", cut);
	return Plugin_Stop;
}

public Action Timer_NavFixCopper(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_COPPER, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Copper window not checked, the map script did not answer (#4226)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Copper window not found in this map's nav, nothing changed (#4226)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Copper window closed to robots, %d ways removed (#4226)", cut);
	return Plugin_Stop;
}

public Action Timer_NavFixUproar(Handle timer)
{
	char reply[32];
	if (!TitanSpots_PathAsk(NAVFIX_UPROAR, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: Uproar crate not checked, the map script did not answer (#4580)");
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: Uproar crate not found in this map's nav, nothing changed (#4580)");
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: Uproar crate no longer in the way, %d ways removed (#4580)", cut);
	return Plugin_Stop;
}
