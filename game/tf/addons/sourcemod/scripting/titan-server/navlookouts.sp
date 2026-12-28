// titan-server: TF2's look at the doors of the map no longer stops the server (titantf/titan#3443).
//
// Two seconds after a door opens or closes, a point changes or a setup ends, TF2 works out its navigation data again
// (CTFNavMesh::RecomputeInternalData), all in one frame. The biggest step is CTFNavMesh::ComputeInvasionAreas: for each
// area of the map, the places from where an enemy can come into view. Bots only turn their heads to these while they walk
// (CTFBot::UpdateLookingAroundForEnemies); no way and no goal comes from them. So that step is left out of the frame, and
// the same work is done for a few areas in each of the next frames. Until its turn, an area keeps the places it had.
// Attack on Teufort does the same on its own maps (nav_lookouts.inc, titantf/titan#2457), so nothing happens here then.

#include <profiler>

#define NAVLOOKOUTS_ALL "CTFNavMesh::ComputeInvasionAreas"
#define NAVLOOKOUTS_AREA "CTFNavArea::ComputeInvasionAreaVectors"
#define NAVLOOKOUTS_LIST "TheNavAreas"
/** The time in one frame, in seconds. A frame has 15 ms. */
#define NAVLOOKOUTS_FRAME 0.001
/** More areas than any map has: the list was not read right. */
#define NAVLOOKOUTS_MOST 65536

// AOT_IsActive: titan/common/aot-side.inc

DynamicDetour g_hNavLookouts;
Handle g_hNavLookoutsArea;
Address g_pNavLookoutsList = Address_Null;   // a CUtlVector of pointers: the elements first, its size at 12
Profiler g_hNavLookoutsClock;
int g_iNavLookoutsNext = -1;                 // the next area, -1: no work
int g_iNavLookoutsFrames;
float g_flNavLookoutsTime;                   // seconds
bool g_bNavLookoutsLogged;                   // on this map

void NavLookouts_MarkOptional()
{
	MarkNativeAsOptional("AOT_IsActive");
}

void NavLookouts_Init()
{
	g_hNavLookoutsClock = new Profiler();
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		g_pNavLookoutsList = conf.GetMemSig(NAVLOOKOUTS_LIST);
		StartPrepSDKCall(SDKCall_Raw);
		if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, NAVLOOKOUTS_AREA))
		{
			g_hNavLookoutsArea = EndPrepSDKCall();
		}
		if (g_pNavLookoutsList != Address_Null && g_hNavLookoutsArea != null
			&& GetFeatureStatus(FeatureType_Native, "DynamicDetour.FromConf") == FeatureStatus_Available)
		{
			g_hNavLookouts = DynamicDetour.FromConf(conf, NAVLOOKOUTS_ALL);
		}
		delete conf;
	}
	if (g_hNavLookouts == null || !g_hNavLookouts.Enable(Hook_Pre, Detour_NavLookouts))
	{
		LogError("Navigation: %s not hooked, the server stops for a moment when TF2 looks at the map's doors again (#3443)", NAVLOOKOUTS_ALL);
	}
}

/** The areas of the map go away with it. */
void NavLookouts_OnMapEnd()
{
	g_iNavLookoutsNext = -1;
	g_bNavLookoutsLogged = false;
}

static int NavLookouts_Count()
{
	int count = LoadFromAddress(g_pNavLookoutsList + view_as<Address>(12), NumberType_Int32);
	return count > 0 && count < NAVLOOKOUTS_MOST ? count : 0;
}

public MRESReturn Detour_NavLookouts()
{
	if (NavLookouts_Count() == 0 || (LibraryExists("aot") && AOT_IsActive()))
	{
		g_iNavLookoutsNext = -1;
		return MRES_Ignored;
	}
	// The ways on the map changed: work that was on starts over.
	g_iNavLookoutsNext = 0;
	g_iNavLookoutsFrames = 0;
	g_flNavLookoutsTime = 0.0;
	return MRES_Supercede;
}

void NavLookouts_OnGameFrame()
{
	if (g_iNavLookoutsNext == -1)
	{
		return;
	}
	int count = NavLookouts_Count();   // read each time: the list is TF2's
	Address areas = LoadFromAddress(g_pNavLookoutsList, NumberType_Int32);
	float time;
	while (g_iNavLookoutsNext < count && time < NAVLOOKOUTS_FRAME)
	{
		Address area = LoadFromAddress(areas + view_as<Address>(g_iNavLookoutsNext++ * 4), NumberType_Int32);
		g_hNavLookoutsClock.Start();
		SDKCall(g_hNavLookoutsArea, area);
		g_hNavLookoutsClock.Stop();
		time += g_hNavLookoutsClock.Time;
	}
	g_iNavLookoutsFrames++;
	g_flNavLookoutsTime += time;
	if (g_iNavLookoutsNext < count)
	{
		return;
	}
	g_iNavLookoutsNext = -1;
	if (!g_bNavLookoutsLogged)
	{
		g_bNavLookoutsLogged = true;
		LogMessage("Navigation: %d areas in %d frames, %.0f ms that TF2 takes in one frame (#3443)", count, g_iNavLookoutsFrames, g_flNavLookoutsTime * 1000.0);
	}
}
