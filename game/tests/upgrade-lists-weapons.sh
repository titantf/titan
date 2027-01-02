#!/bin/bash
# Sourced by upgrade-lists.sh (titantf/titan#7007); never run alone and never on a live server. The real
# titan-robotweapons and titan-tf2loadout for its Soldier, who counts as a player there. They get test commands:
#   test_custom_choose <client> <slot> <weapon>   their choice of a custom weapon (custom-weapons.sh)
#   test_robot_loadout <client> <json>            what the site answers for their Titan loadout
#   test_robot_take <client>                      they take a robot copy of the weapon in their hands
#   test_robot_none <client>                      that one is gone
#   test_robot_pickup <client>                    they press the pickup key at a weapon on the ground
. "$ROOT/game/tests/custom-weapons.sh"

upgrade_weapons_fetch() {
	custom_weapons_fetch
	local s=$CW/scripting
	# Only the bots of upgrade-lists-test.sp are players, not the robots of the wave. Each has an account of their own.
	cat >$s/include/test-players.inc <<'EOF'
stock bool Test_IsNoPlayer(int client)
{
	char name[32];
	GetClientName(client, name, sizeof(name));
	return strncmp(name, "Test ", 5) != 0;
}
stock int Test_Account(int client)
{
	return Test_IsNoPlayer(client) ? 0 : 7000 + GetClientUserId(client);
}
#define IsFakeClient(%1) Test_IsNoPlayer(%1)
#define GetSteamAccountID(%1) Test_Account(%1)
EOF
	sed -i 's/^#include <sourcemod>$/&\n#include <test-players>/' $s/titan-robotweapons.sp
	grep -q '^#include <test-players>$' $s/titan-robotweapons.sp || die "the Soldier does not count as a player in titan-robotweapons"
	cat >>$s/titan-robotweapons.sp <<'EOF'

public void OnAllPluginsLoaded()
{
	RegServerCmd("test_robot_loadout", Test_Loadout, "<client> <json>");
	RegServerCmd("test_robot_take", Test_Take, "<client>");
	RegServerCmd("test_robot_none", Test_None, "<client>");
	RegServerCmd("test_robot_pickup", Test_PickUp, "<client>");
}

Action Test_Loadout(int args)
{
	char text[512];
	GetCmdArg(2, text, sizeof(text));
	ReplaceString(text, sizeof(text), "'", "\"");
	JSONObject body = JSONObject.FromString(text);
	Loadout_OnWeapons(200, body, "", GetClientUserId(GetCmdArgInt(1)));
	delete body;
	return Plugin_Handled;
}

Action Test_Take(int args)
{
	int client = GetCmdArgInt(1);
	RobotWeaponItem item;
	if (!Drop_ItemOf(client, RobotWeaponSource_Robot, "Soldier", item))
	{
		ThrowError("no weapon that a robot could have");
	}
	item.scale = 1.0;
	item.keptBy = TITAN_FOUND_NEVER_KEPT;
	RobotWeapon_SetRarity(item);
	if (!Hold_Take(client, item))
	{
		ThrowError("the robot weapon could not be made");
	}
	return Plugin_Handled;
}

Action Test_PickUp(int args)
{
	Pickup_Frame(GetClientUserId(GetCmdArgInt(1)));
	return Plugin_Handled;
}

Action Test_None(int args)
{
	Hold_Forget(GetCmdArgInt(1));
	return Plugin_Handled;
}
EOF
	grep -q 'OnAllPluginsLoaded' "$SCRIPTING/titan-robotweapons.sp" && die "titan-robotweapons has an OnAllPluginsLoaded of its own now"
	cw_compile $s/titan-robotweapons.sp $s
}

upgrade_weapons_install() { # after SourceMod
	custom_weapons_install
	cp $CW/titan-robotweapons.smx $SM/plugins/
}
