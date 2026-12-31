// titan-mvm: ways of the nav mesh that no robot can walk, as rows for each map (#5106 to #5110, #5268).
//
// Robots stopped at the same places again and again on these maps. The nav mesh leads them through a wall, under
// a slope or a stair that is too low, up an edge too high to jump on, or against an ambulance or a shut gate
// that it does not know. Every way here was measured against the map: no robot of size 1 fits, or it leads only into a
// place with no way out. Those ways go. Each row also names a way out of the same area that stays; where that
// one is missing nothing changes, so another version of a map with another nav stays as it is.
//
// - Adventure of 30 Wave episode 2 (#5106): the slopes under two bridges, the ambulance, an edge.
// - Adventure of 30 Wave episode 4 (#5107): a wall, the gap between a pillar and a torch, the side of a ramp.
// - Airdrop (#5108): the drop off a steep piece of ground onto a closed-off floor.
// - Bigrock (#5109): two corners behind invisible walls.
// - Machine Attacks episode 8 (#5110): the space under a stair.
// - Canyon Push (#5268): the gate at RED's spawn that never opens; the doors beside it stay.
//
// To add a map: a line in NAVFIX_ROW_MAPS and its rows at the same place in NAVFIX_ROWS.
// navfix.sp calls NavFix_RowsOnMapStart.

#define NAVFIX_ROWS_SCRIPT 4096 // room for the function and the longest rows

// A part of the map's name, how the log calls it, its issue.
static const char NAVFIX_ROW_MAPS[][][] = {
	{ "mvm_adventure_of_30wave_ep2", "Adventure of 30 Wave episode 2", "#5106" },
	{ "mvm_adventure_of_30wave_ep4", "Adventure of 30 Wave episode 4", "#5107" },
	{ "mvm_airdrop", "Airdrop", "#5108" },
	{ "mvm_bigrock", "Bigrock", "#5109" },
	{ "mvm_ma_ep8", "Machine Attacks episode 8", "#5110" },
	{ "mvm_canyonpush", "Canyon Push", "#5268" },
};

// Each row: from, to, the way that stays. All are points on the nav areas.
static const char NAVFIX_ROWS[][] = {
	// Adventure of 30 Wave episode 2
	"[575,1375,257,600,1250,168,762,1388,268],"
... "[1538,1912,141,1375,1875,144,1688,1800,112],"
... "[1538,1912,141,1412,1938,148,1688,1800,112],"
... "[1538,1912,141,1450,1838,117,1688,1800,112],"
... "[-162,1675,26,-188,1550,17,-88,1850,23],"
... "[-162,1675,26,-238,1600,33,-88,1850,23],"
... "[1250,1975,228,1375,1875,144,1150,2062,276],"
... "[1250,1975,228,1338,1838,152,1150,2062,276],"
... "[1412,1775,140,1338,1838,152,1362,1612,177],"
... "[1412,1775,140,1400,1838,127,1362,1612,177],"
... "[1412,1775,140,1450,1838,117,1362,1612,177],"
... "[-188,1550,17,-162,1675,26,-112,1512,-8],"
... "[-188,1550,17,-250,1475,34,-112,1512,-8],"
... "[-188,1550,17,-238,1600,33,-112,1512,-8],"
... "[-188,1550,17,-238,1538,31,-112,1512,-8],"
... "[-62,2138,79,-112,2212,147,25,2262,155],"
... "[588,1125,225,600,1250,168,525,1062,232],"
... "[588,1125,225,550,1275,119,525,1062,232],"
... "[500,1150,183,550,1275,119,375,1138,166],"
... "[662,1212,215,600,1250,168,575,1375,257],"
... "[-262,1388,34,-262,1425,38,-362,1362,77],"
... "[-200,1462,19,-250,1475,34,-188,1550,17],"
... "[1338,1950,181,1375,1875,144,1250,1975,228],"
... "[1338,1950,181,1362,1962,181,1250,1975,228],"
... "[1375,1988,179,1388,1962,168,1362,2050,214],"
... "[1375,1988,179,1362,1962,181,1362,2050,214],"
... "[-212,1400,19,-262,1425,38,-225,1350,22],"
... "[-212,1438,23,-250,1475,34,-212,1400,19],"
... "[-212,1438,23,-262,1425,38,-212,1400,19],"
... "[-112,2212,147,-62,2138,79,25,2262,155],"
... "[1412,2000,173,1412,1938,148,1462,2025,183],"
... "[1500,1838,118,1450,1838,117,1538,1912,141]",
	// Adventure of 30 Wave episode 4
	"[1425,-1925,706,1288,-2062,706,1400,-1612,706],"
... "[1425,-1925,706,1362,-2062,706,1400,-1612,706],"
... "[1425,-1925,706,1438,-2062,706,1400,-1612,706],"
... "[1425,-1925,706,1500,-2062,706,1400,-1612,706],"
... "[1425,-1925,706,1562,-2062,706,1400,-1612,706],"
... "[1125,-1975,706,1288,-2062,706,1425,-1925,706],"
... "[1238,-500,706,1162,-462,706,1425,-475,706],"
... "[1238,-500,706,1175,-538,706,1425,-475,706],"
... "[12,-1712,904,-75,-1812,762,-62,-1662,904],"
... "[12,-1712,904,75,-1812,855,-62,-1662,904],"
... "[1125,-588,706,1175,-538,706,962,-825,706],"
... "[1125,-588,706,1162,-562,710,962,-825,706],"
... "[-62,-1662,904,-75,-1812,762,-62,-1488,904],"
... "[-75,-1812,762,-38,-1888,706,75,-1812,855],"
... "[75,-1812,855,100,-1838,706,-75,-1812,762],"
... "[1212,-2062,706,1288,-2062,706,1125,-1975,706],"
... "[1625,-2062,706,1562,-2062,706,1812,-1725,418]",
	// Airdrop
	"[1638,-1475,342,1712,-1512,211,1662,-1462,326]",
	// Bigrock
	"[675,3250,333,762,3188,332,788,3300,333],"
... "[-1438,4750,78,-1362,4862,80,-1400,4538,89],"
... "[-1438,4750,78,-1412,4875,77,-1400,4538,89],"
... "[-1438,4750,78,-1438,4862,76,-1400,4538,89],"
... "[862,3438,334,912,3388,331,950,3550,334],"
... "[788,3300,333,838,3288,331,675,3250,333],"
... "[-1362,4862,80,-1438,4750,78,-1325,4738,87],"
... "[-1362,4862,80,-1412,4875,77,-1325,4738,87],"
... "[-1362,4862,80,-1388,4912,77,-1325,4738,87],"
... "[775,3225,332,762,3188,332,675,3250,333],"
... "[850,3325,332,838,3288,331,862,3438,334],"
... "[925,3425,331,912,3388,331,950,3550,334]",
	// Machine Attacks episode 8
	"[-7438,-25,662,-7450,-138,626,-7438,-138,742],"
... "[-7450,-138,626,-7438,-25,662,-7300,-138,626],"
... "[-7450,-138,626,-7562,-138,626,-7300,-138,626],"
... "[-7300,-138,626,-7450,-138,626,-7275,-38,626]",
	// Canyon Push
	"[1688,-1562,-102,1712,-1738,-110,1688,-1300,-98],"
... "[1788,-1662,-102,1838,-1738,-108,1875,-1650,-93],"
... "[1788,-1662,-102,1775,-1812,-122,1875,-1650,-93],"
... "[1788,-1662,-102,1712,-1738,-110,1875,-1650,-93],"
... "[1838,-1738,-108,1788,-1662,-102,1862,-1962,-127],"
... "[1838,-1738,-108,1875,-1650,-93,1862,-1962,-127],"
... "[1775,-1812,-122,1788,-1662,-102,1862,-1962,-127],"
... "[1875,-1650,-93,1838,-1738,-108,1862,-1525,-92],"
... "[1738,-1650,-101,1712,-1738,-110,1688,-1562,-102],"
... "[1712,-1738,-110,1688,-1562,-102,1775,-1812,-122],"
... "[1712,-1738,-110,1788,-1662,-102,1775,-1812,-122],"
... "[1712,-1738,-110,1738,-1650,-101,1775,-1812,-122],"
... "[1712,-1738,-110,1662,-1700,-105,1775,-1812,-122],"
... "[1662,-1750,-109,1662,-1700,-105,1712,-1738,-110],"
... "[1662,-1700,-105,1712,-1738,-110,1562,-1575,-102],"
... "[1662,-1700,-105,1662,-1750,-109,1562,-1575,-102]",
};

// "tsn <ways that are gone>", -1 when none of the places is there.
static const char NAVFIX_ROWS_RUN[] =
	"function TitanNavFix_Rows(rows) {\n"
... "	local cut = -1\n"
... "	foreach (w in rows) {\n"
... "		local from = NavMesh.GetNavArea(Vector(w[0], w[1], w[2]), 40.0), to = NavMesh.GetNavArea(Vector(w[3], w[4], w[5]), 40.0)\n"
... "		local stays = NavMesh.GetNavArea(Vector(w[6], w[7], w[8]), 40.0)\n"
... "		if (from == null || to == null || stays == null || from == to || from == stays || to == stays)\n"
... "			continue\n"
... "		if (!from.IsConnected(stays, 4))\n"
... "			continue\n"
... "		if (cut < 0)\n"
... "			cut = 0\n"
... "		if (from.IsConnected(to, 4)) {\n"
... "			from.Disconnect(to)\n"
... "			if (!from.IsConnected(to, 4))\n"
... "				cut++\n"
... "		}\n"
... "	}\n"
... "	self.KeyValueFromString(\"targetname\", \"tsn \" + cut)\n"
... "}\n"
... "TitanNavFix_Rows([";

void NavFix_RowsOnMapStart()
{
	for (int i = 0; i < sizeof(NAVFIX_ROW_MAPS); i++)
	{
		if (Mvm_MapContains(NAVFIX_ROW_MAPS[i][0]))
		{
			CreateTimer(NAVFIX_DELAY, Timer_NavFixRows, i, TIMER_FLAG_NO_MAPCHANGE);
			return;
		}
	}
}

public Action Timer_NavFixRows(Handle timer, int map)
{
	char script[NAVFIX_ROWS_SCRIPT], reply[32];
	strcopy(script, sizeof(script), NAVFIX_ROWS_RUN);
	StrCat(script, sizeof(script), NAVFIX_ROWS[map]);
	StrCat(script, sizeof(script), "])\n");
	if (!TitanSpots_PathAsk(script, reply, sizeof(reply)) || strncmp(reply, "tsn ", 4) != 0)
	{
		LogMessage("titan-mvm: %s's dead ends not checked, the map script did not answer (%s)", NAVFIX_ROW_MAPS[map][1], NAVFIX_ROW_MAPS[map][2]);
		return Plugin_Stop;
	}
	int cut = StringToInt(reply[4]);
	if (cut < 0)
	{
		LogMessage("titan-mvm: %s's dead ends not found in this map's nav, nothing changed (%s)", NAVFIX_ROW_MAPS[map][1], NAVFIX_ROW_MAPS[map][2]);
		return Plugin_Stop;
	}
	LogMessage("titan-mvm: %s's dead ends closed to robots, %d ways removed (%s)", NAVFIX_ROW_MAPS[map][1], cut, NAVFIX_ROW_MAPS[map][2]);
	return Plugin_Stop;
}
