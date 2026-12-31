// The longest wait between two game frames, for workshop-first.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

float g_fLast;
float g_fLongest;

public void OnPluginStart()
{
	RegServerCmd("wf_reset", Cmd_Reset);
	RegServerCmd("wf_say", Cmd_Say);
}

public void OnMapStart()
{
	LogMessage("WF ready");
}

public void OnGameFrame()
{
	float now = GetEngineTime();
	if (g_fLast > 0.0 && now - g_fLast > g_fLongest)
	{
		g_fLongest = now - g_fLast;
	}
	g_fLast = now;
}

public Action Cmd_Reset(int args)
{
	g_fLongest = 0.0;
	return Plugin_Handled;
}

public Action Cmd_Say(int args)
{
	char name[32];
	GetCmdArg(1, name, sizeof(name));
	LogMessage("WF %s longest=%.0f ms", name, g_fLongest * 1000.0);
	return Plugin_Handled;
}
