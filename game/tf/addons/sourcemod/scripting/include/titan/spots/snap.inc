// Put a point on the nearest walkable nav area (titantf/titan#1278): a boss a
// player aims at a far ledge, a roof or open ground off the nav mesh stands
// on the floor of the closest area a team can walk to, so its NextBot can
// path to players. Uses the same hidden logic_script as titan/spots.
#if defined _titan_spots_snap_included
 #endinput
#endif
#define _titan_spots_snap_included

#include <titan/spots>

stock int g_iTitanSpotsSnapScript = INVALID_ENT_REFERENCE; // the script entity the function below is defined on

stock const char TITAN_SPOTS_SNAP_SCRIPT[] =
	"function TitanSpots_Clamp(v, lo, hi) {\n"
... "	return v < lo ? lo : (v > hi ? hi : v)\n"
... "}\n"
... "function TitanSpots_Near(x, y, z, r) {\n"
... "	local c = TitanSpots_Cache()\n"
... "	local p = Vector(x, y, z), s = \"tsn off\"\n"
... "	local a = NavMesh.GetNavArea(p, 96.0)\n"
... "	if (a == null)\n"
... "		a = NavMesh.GetNearestNavArea(p, r, false, true)\n"
... "	if (c.all == 0)\n"
... "		s = \"tsn nonav\"\n"
... "	else if (a == null)\n"
... "		s = \"tsn off\"\n"
... "	else if (a.HasAttributeTF(2 | 4))\n"
... "		s = \"tsn room\"\n"
... "	else if (c.reach && !a.IsReachableByTeam(2) && !a.IsReachableByTeam(3))\n"
... "		s = \"tsn unreachable\"\n"
... "	else {\n"
... "		local c0 = a.GetCorner(0), c2 = a.GetCorner(2)\n"
... "		local lx = c0.x < c2.x ? c0.x : c2.x, hx = c0.x < c2.x ? c2.x : c0.x\n"
... "		local ly = c0.y < c2.y ? c0.y : c2.y, hy = c0.y < c2.y ? c2.y : c0.y\n"
... "		local ix = (hx - lx) > 64 ? 24.0 : (hx - lx) / 2.0, iy = (hy - ly) > 64 ? 24.0 : (hy - ly) / 2.0\n"
... "		local q = Vector(TitanSpots_Clamp(x, lx + ix, hx - ix), TitanSpots_Clamp(y, ly + iy, hy - iy), z)\n"
... "		q.z = a.GetZ(q)\n"
... "		s = format(\"tsn ok %.1f %.1f %.1f\", q.x, q.y, q.z)\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", s)\n"
... "}\n";

/**
 * The nearest floor point of a walkable nav area within `radius` of `pos`
 * (kept a little in from the area's edges) in `out`. True with `out` = `pos`
 * when the map has no nav mesh or VScript does not answer. False with the
 * reason for the player when no area is near, or the area is a spawn room or
 * one no team can walk to from its spawn.
 */
stock bool TitanSpots_Snap(const float pos[3], float radius, float out[3], char[] reason, int maxlen)
{
	for (int i = 0; i < 3; i++)
	{
		out[i] = pos[i];
	}
	int ent = TitanSpots_Script();
	if (ent == -1)
	{
		return true;
	}
	int ref = ent < 0 ? ent : EntIndexToEntRef(ent);
	if (ref != g_iTitanSpotsSnapScript)
	{
		SetVariantString(TITAN_SPOTS_SNAP_SCRIPT);
		AcceptEntityInput(ent, "RunScriptCode");
		g_iTitanSpotsSnapScript = ref;
	}
	char cmd[96], reply[64];
	DispatchKeyValue(ent, "targetname", "");
	FormatEx(cmd, sizeof(cmd), "TitanSpots_Near(%.1f, %.1f, %.1f, %.1f)", pos[0], pos[1], pos[2], radius);
	SetVariantString(cmd);
	AcceptEntityInput(ent, "RunScriptCode"); // runs now, in this frame
	GetEntPropString(ent, Prop_Data, "m_iName", reply, sizeof(reply));
	char parts[5][16];
	int n = ExplodeString(reply, " ", parts, sizeof(parts), sizeof(parts[]));
	if (n < 2 || !StrEqual(parts[0], "tsn") || StrEqual(parts[1], "nonav"))
	{
		return true;
	}
	if (StrEqual(parts[1], "ok") && n == 5)
	{
		for (int i = 0; i < 3; i++)
		{
			out[i] = StringToFloat(parts[i + 2]);
		}
		return true;
	}
	if (StrEqual(parts[1], "room"))
	{
		strcopy(reason, maxlen, "that is inside a spawn room");
	}
	else if (StrEqual(parts[1], "unreachable"))
	{
		strcopy(reason, maxlen, "players cannot walk to that place");
	}
	else
	{
		strcopy(reason, maxlen, "there is no walkable ground near there");
	}
	return false;
}

/** Map start: the function is defined again on the new map's script entity. */
stock void TitanSpots_SnapOnMapStart()
{
	g_iTitanSpotsSnapScript = INVALID_ENT_REFERENCE;
}
