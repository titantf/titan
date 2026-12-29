#!/usr/bin/env bash
# The mission files of game/custom/mvm on this server (titantf/titan#5310). Sourced by setup.sh in step 4 and by
# mission-pull.sh, never run alone: it uses the variables G, TF, SM, LOG, VENDOR_CACHE and TITAN_GAMEMODES and the helpers
# say, as_tf2, tf2_install and tf2_write of the one that sources it. files-check.py has the same list (PLACES).
as_tf2 mkdir -p "$TF"/{custom,scripts/{population,ma_pu,titan_upgrades,vscripts}}
. "$G/server/setup-mission-renames.sh"   # #1151: old mission names on the server take the mvm_<map>_<difficulty>_<mission> name first
tf2_install "$G"/custom/mvm/population/*.pop "$TF/scripts/population/"
tf2_install "$G"/custom/mvm/population-community/*.pop "$TF/scripts/population/"
tf2_install "$G"/custom/mvm/mission-vscripts/*.nut "$TF/scripts/vscripts/"
tf2_install "$G/custom/mvm/missions-pulled.txt" "$SM/configs/"   # #708: missions titan-mvm never picks or offers
tf2_install "$G"/custom/mvm/scripts/ma_pu/*.txt "$TF/scripts/ma_pu/"
tf2_install "$G"/custom/mvm/scripts/titan_upgrades/*.txt "$TF/scripts/titan_upgrades/"   # #1640
tf2_install "$G"/custom/mvm/scripts/soundscapes_*.txt "$TF/scripts/"
. "$G/server/setup-potato-memes.sh"   # #962, last: on an MvM server it also fetches the missions' models and sounds
