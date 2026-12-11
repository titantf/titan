// titan-mapshot: the server half of the map capture rig (docs/game/MAPSHOT.md).
// Loaded only on the render server, never on a game server: it is not in
// game/plugins.txt and the release never ships it. The driver
// (scripts/game/mapshot) starts the server with sv_cheats 1, joins it with a
// TF2 client and calls the commands below over RCON; it takes the screenshots
// itself through the client's console and builds the manifest.
//
// Server console and RCON only (RegServerCmd: players cannot run them). Every
// answer line starts with "MAPSHOT " so the driver can parse it
// (scripts/game/mapshot/protocol.ts):
//   sm_mapshot_views                  the map's cameras, or the fallback views
//   sm_mapshot_area                   playable bounds, sky height, world bounds
//   sm_mapshot_client                 the render client, once it is in game
//   sm_mapshot_prepare <userid>       spectator, free camera, no panels
//   sm_mapshot_place <userid> <x> <y> <z> <pitch> <yaw> <roll> <fov>
//                                     puts the client's eye there
//   sm_mapshot_where <userid>         eye position, angles, fov, observer mode
//
// Modules (titan-mapshot/*.sp): lump (entity lump reads), views (cameras),
// fallback (spawn rooms and objective), area (overview bounds), client.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <titan/version>

#include "titan-mapshot/lump.sp"
#include "titan-mapshot/views.sp"
#include "titan-mapshot/area.sp"
#include "titan-mapshot/fallback.sp"
#include "titan-mapshot/client.sp"

public Plugin myinfo =
{
	name = "Titan Mapshot",
	author = "Titan",
	description = "Map capture rig: cameras, overview bounds and the render client's view",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("sm_mapshot_views", Command_Views, "List the map's cameras (or the fallback views)");
	RegServerCmd("sm_mapshot_area", Command_Area, "Playable bounds and sky height for the overview");
	RegServerCmd("sm_mapshot_client", Command_Client, "The render client, once it is in game");
	RegServerCmd("sm_mapshot_prepare", Command_Prepare, "sm_mapshot_prepare <userid>: spectator, free camera");
	RegServerCmd("sm_mapshot_place", Command_Place, "sm_mapshot_place <userid> <x> <y> <z> <pitch> <yaw> <roll> <fov>");
	RegServerCmd("sm_mapshot_where", Command_Where, "sm_mapshot_where <userid>: where the client looks");
}
