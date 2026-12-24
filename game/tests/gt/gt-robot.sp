#include <sourcemod>
#include <titan/gold-weapon>
public void OnPluginStart() { RegServerCmd("gt_gold", Command_Gold, "gt"); }
public Action Command_Gold(int args)
{
	char on[4]; GetCmdArg(1, on, sizeof(on));
	for (int i = 1; i <= MaxClients; i++) if (IsClientInGame(i) && IsFakeClient(i) && IsPlayerAlive(i)) TitanSkin_GoldRobot(i, on[0] == '1');
	PrintToServer("GT gold robots %s", on);
	return Plugin_Handled;
}
