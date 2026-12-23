// titan-mvm: nav fixes for robot spawns (#1543). At Estate's side building the shortest way out of
// the robot spawn leads through a nav area of 25 by 25 units in the corner between the wall and a
// brick pillar, where big robots do not fit. The wide opening right beside it leads to the same
// place, so robots are no longer sent through the corner. In every mission of the map.
//
// titan-mvm.sp calls NavFix_OnMapStart.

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

void NavFix_OnMapStart()
{
	if (Mvm_MapContains("mvm_estate"))
	{
		CreateTimer(NAVFIX_DELAY, Timer_NavFix, _, TIMER_FLAG_NO_MAPCHANGE);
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
