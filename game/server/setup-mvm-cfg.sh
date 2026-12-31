# shellcheck shell=bash
# Sourced by setup.sh (TF, ENV, tf2_write, say): cfg/titan-mvm.cfg, run by server.cfg at every map start.
# Defenders: TF2's own limits, no plugin. sm_cvar sets them even where TF2 hides them from cfgs.
# TITAN_MVM_EXTENDED_UPGRADES (titantf/titan#1640): 1 = the extended upgrade station, 0 = TF2's own list.
[[ ${TITAN_MVM_EXTENDED_UPGRADES:=1} == [01] ]] || { say "bad TITAN_MVM_EXTENDED_UPGRADES in $ENV (0 or 1)"; exit 2; }
# TITAN_MVM_BUFFS (titantf/titan#2006): 1 = !buffs, leftover cash buys buffs for a wave, 0 = no such menu.
[[ ${TITAN_MVM_BUFFS:=1} == [01] ]] || { say "bad TITAN_MVM_BUFFS in $ENV (0 or 1)"; exit 2; }
# titan-mvm's own two only where that plugin loads: elsewhere (the Idle server) SourceMod logs an error for each at every map start.
mvm_own=
if [[ " $TITAN_PLUGINS " == *" titan-mvm "* ]]; then
	mvm_own=$(
		cat <<OWN
sm_cvar titan_mvm_extended_upgrades $TITAN_MVM_EXTENDED_UPGRADES
sm_cvar titan_mvm_buffs $TITAN_MVM_BUFFS
OWN
	)
fi
tf2_write "$TF/cfg/titan-mvm.cfg" 644 <<CFG
// Written by game/server/setup.sh from TITAN_MVM_DEFENDERS, TITAN_MVM_EXTENDED_UPGRADES and TITAN_MVM_BUFFS in $ENV.
sm_cvar tf_mvm_defenders_team_size $TITAN_MVM_DEFENDERS
sm_cvar tf_mvm_max_connected_players 10
$mvm_own
CFG
