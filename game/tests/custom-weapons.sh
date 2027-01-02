#!/bin/bash
# Sourced by plugin-tests.sh for the test titan-custom-weapons (titantf/titan#886); never run alone and never on a live
# server. It puts titan-tf2loadout on the server with the plugins it needs and the weapon files of
# titantf/Custom-Weapons, at the same commit as our servers. The caller has ROOT, SCRIPTING, SM, say and die.
CW=/tmp/custom-weapons

cw_pinned() { # url, sha256, file
	curl -fsSL --retry 3 --max-time 120 -o "$CW/$3" "$1" && echo "$2  $CW/$3" | sha256sum -c --quiet - || die "$3 did not download, or is another file now"
}

cw_compile() { # the source, the scripting folder it is compiled with
	local name
	name=$(basename "$1" .sp)
	(cd /tmp && /tmp/sm/addons/sourcemod/scripting/spcomp64 "$1" -i"$2" -i/tmp/sm/addons/sourcemod/scripting/include -i"$2/include" -o"$CW/$name.smx") || die "$name does not compile"
}

custom_weapons_fetch() { # first, as TF2 takes minutes to download
	say "titan-tf2loadout, the plugins it needs and the weapon files"
	local s=$CW/scripting
	mkdir -p $CW
	bash "$ROOT/game/scripts/fetch-custom-weapons.sh" || die "the weapon files did not download"
	# The release of game/server/setup-addons.sh
	cw_pinned https://github.com/nosoop/SM-TFEconData/releases/download/0.19.1.10/tf_econ_data.smx 80fc257d32165fd14fa71cb8616a66dcf2e233a0ee0155e78bc36be85180ca67 tf_econ_data.smx
	cw_compile "$ROOT/game/server/plugins/tf2attributes.sp" "$SCRIPTING"
	# titan-tf2loadout with these changes: a bot counts as a player whose cookies have come, test_custom_choose makes a
	# choice, test_custom_page puts the rows of the menu page in the convar test_custom_rows, test_custom_pick picks one of
	# them and test_custom_rejoin forgets the player as at a disconnect and reads the cookies as at a join.
	cp -r "$SCRIPTING" $s
	cp "$ROOT/game/tests/spy-disguise/bots.inc" $s/include/test-bots.inc
	# titan-api is not on this server, and titan/common/chat would make it a plugin that must be there.
	sed -i 's/^#include <sourcemod>$/&\n#include <test-bots>\n#undef REQUIRE_PLUGIN\n#include <titan\/api>\n#define REQUIRE_PLUGIN/' $s/titan-tf2loadout.sp
	grep -q '^#include <test-bots>$' $s/titan-tf2loadout.sp || die "a bot does not count as a player in titan-tf2loadout"
	sed -i 's/AreClientCookiesCached(client)/true/' $s/titan-tf2loadout/custom.sp
	! grep -q AreClientCookiesCached $s/titan-tf2loadout/custom.sp || die "a bot has no cookies in titan-tf2loadout"
	cat >>$s/titan-tf2loadout.sp <<'EOF'

ConVar g_cvTestRows;

public void OnAllPluginsLoaded()
{
	RegServerCmd("test_custom_choose", Test_Choose, "<client> <slot> <weapon>");
	RegServerCmd("test_custom_page", Test_Page, "<client> <class>");
	RegServerCmd("test_custom_pick", Test_PickRow, "<client> <class> <row>");
	RegServerCmd("test_custom_rejoin", Test_Rejoin, "<client>");
	g_cvTestRows = CreateConVar("test_custom_rows", "", "The rows of the page: info=text, with | after each");
}

Action Test_Page(int args)
{
	char rows[512], info[64], text[96];
	int client = GetCmdArgInt(1), classType = GetCmdArgInt(2);
	if (Menu_HasCustom(classType))
	{
		Menu menu = Menu_CustomPage(client, classType);
		for (int i = 0; i < menu.ItemCount; i++)
		{
			int style;
			menu.GetItem(i, info, sizeof(info), style, text, sizeof(text));
			Format(rows, sizeof(rows), "%s%s=%s|", rows, info, text);
		}
		delete menu;
	}
	g_cvTestRows.SetString(rows);
	return Plugin_Handled;
}

Action Test_PickRow(int args)
{
	char info[CUSTOM_ID];
	GetCmdArg(3, info, sizeof(info));
	Menu_PickCustom(GetCmdArgInt(1), GetCmdArgInt(2), info);
	return Plugin_Handled;
}

Action Test_Rejoin(int args)
{
	int client = GetCmdArgInt(1);
	Custom_Forget(client);
	for (int cls = 1; cls <= 9; cls++)
	{
		for (int slot = 0; slot < CUSTOM_SLOTS; slot++)
		{
			if (Custom_Chosen(client, cls, slot) != 0)
			{
				ThrowError("a player who left still has a choice");
			}
		}
	}
	OnClientCookiesCached(client);
	return Plugin_Handled;
}

Action Test_Choose(int args)
{
	char id[CUSTOM_ID];
	int client = GetCmdArgInt(1);
	GetCmdArg(3, id, sizeof(id));
	Custom_Choose(client, view_as<int>(TF2_GetPlayerClass(client)), GetCmdArgInt(2), id);
	return Plugin_Handled;
}
EOF
	cw_compile $s/titan-tf2loadout.sp $s
}

custom_weapons_install() { # after SourceMod
	cp $CW/{tf_econ_data,tf2attributes,titan-tf2loadout}.smx $SM/plugins/
	cp "$ROOT"/game/tf/addons/sourcemod/gamedata/tf2.{attributes,econ_data,titan}.txt $SM/gamedata/
	mkdir -p $SM/configs/titan
	cp -r "$ROOT/build/game/custom-weapons/weapons" $SM/configs/titan/custom-weapons
	# A file that was cut off: refused, and the others still work.
	head -n 8 "$ROOT/build/game/custom-weapons/weapons/scout/pit-stop.txt" >$SM/configs/titan/custom-weapons/scout/broken.txt
}
