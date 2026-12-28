// The settings of the titan plugins (#4048). SourceMod keeps a setting when its plugin unloads. A plugin
// update that loads on a map change and has another default for it gets the old setting back, with the old
// value, until the game process restarts. So every CreateConVar of a plugin with this include also compares
// the default: a setting that still has its old default takes the new one, and the limits are the new ones. A value from a cfg file or from
// staff stays. The cfg files run after the plugins load, so they win on the next map too.
// Only the default the setting was first made with is known: a second change of the same default before the
// process restarts is not seen.
#if defined _titan_common_convar_included
 #endinput
#endif
#define _titan_common_convar_included

#include <sourcemod>

/** SourceMod's own native, also after the #define at the end of this file. */
#define Titan_PlainConVar CreateConVar

/** CreateConVar, and a setting left by the plugin's last version takes a changed default. */
stock ConVar Titan_CreateConVar(const char[] name, const char[] defaultValue, const char[] description = "", int flags = 0, bool hasMin = false, float min = 0.0, bool hasMax = false, float max = 0.0)
{
	ConVar cvar = Titan_PlainConVar(name, defaultValue, description, flags, hasMin, min, hasMax, max);
	cvar.SetBounds(ConVarBound_Lower, hasMin, min); // kept as well: a new default past the old limit would be cut
	cvar.SetBounds(ConVarBound_Upper, hasMax, max);
	char first[1024], value[1024];
	cvar.GetDefault(first, sizeof(first));
	if (StrEqual(first, defaultValue))
	{
		return cvar;
	}
	cvar.GetString(value, sizeof(value));
	if (StrEqual(value, first))
	{
		cvar.SetString(defaultValue);
		LogMessage("Setting %s takes the new default of this plugin version (#4048)", name);
	}
	return cvar;
}

#define CreateConVar Titan_CreateConVar
