// people.sh puts this after `#include <sourcemod>` in its copies of the plugins: there every bot counts as a player.
// One native call for one, so that what is measured stays the same.
stock bool Test_IsFake(int client)
{
	return !IsClientConnected(client);
}
/** GetClientTime fails for a bot. */
stock float Test_Time(int client)
{
	return IsClientInGame(client) ? GetGameTime() : 0.0;
}
#define IsFakeClient(%1) Test_IsFake(%1)
#define GetClientTime(%1) Test_Time(%1)
