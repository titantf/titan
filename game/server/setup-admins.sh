#!/usr/bin/env bash
# Part of step 5 of setup.sh: SourceMod admins.
# Sourced by setup.sh, never run alone: it uses the variables and helpers that setup.sh defines.

# SourceMod admins: titan.tf staff. Every admin gets every flag but root (a-t, rcon m included); no one gets z (#1312).
# The website roles (titan-admin) give admins and root the same a-t.
# titan-owners has no flags: it allows the commands of Dev Cmds (#1765), which ask for root. titan-admin adds the
# accounts with the website role root to it, so admins and the list below do not get them.
c=$SM/configs
{
	echo "// Written by game/server/setup.sh. Hand edits are lost."; echo 'Groups'; echo '{'
	printf '\t"titan-admins"\n\t{\n\t\t"flags"\t\t\t"abcdefghijklmnopqrst"\n\t\t"immunity"\t\t"90"\n\t}\n'
	printf '\t"titan-owners"\n\t{\n\t\t"Overrides"\n\t\t{\n'
	sed -nE 's/^[[:space:]]*DevCmd\("(sm_[a-z]+)",.*/\t\t\t"\1"\t"allow"/p' "$G/server/plugins/sm_dev_cmds.sp"
	printf '\t\t}\n\t}\n'
	echo '}'
} | tf2_write "$c/admin_groups.cfg" 644
{
	echo "// Written by game/server/setup.sh from $R/admins/titan-admins.list. Hand edits are lost."
	if [[ -f $R/admins/titan-admins.list ]]; then
		while read -r id _; do
			[[ $id =~ ^7656(119[0-9]|120[0-2])[0-9]{9}$ ]] || continue
			echo "\"[U:1:$((id - 76561197960265728))]\" \"@titan-admins\""
		done < "$R/admins/titan-admins.list"
	fi
} | tf2_write "$c/admins_simple.ini" 644
n=$(grep -c '"@titan-admins"' "$c/admins_simple.ini" || true); say "$n titan-admins"   # counted in the file: the loop ran in a subshell
tf2_install "$G/tf/addons/sourcemod/configs/admin_overrides.cfg" "$c/"   # command access (resize: t self, b others)
