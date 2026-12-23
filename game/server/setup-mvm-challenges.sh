#!/usr/bin/env bash
# Part of step 4 of setup.sh with TITAN_GAMEMODES=mvm: the challenge files of titan-mvm-challenges
# (titantf/titan#934 Machine Attacks, #950 30 Waves). Sourced by setup.sh, never run alone: it uses
# the variables and helpers that setup.sh defines.

# configs/mvm-challenges is replaced as a whole, like ma-talk: a map whose file left the repo has no
# challenges. The plugin loads only when TITAN_PLUGINS lists titan-mvm-challenges.
# The guide files of titan-mvm (titantf/titan#1603, guide_<map>.cfg) go in the same folder.
as_tf2 rm -rf "$SM/configs/mvm-challenges.new"
as_tf2 mkdir -p "$SM/configs/mvm-challenges.new"
mvm_challenges=0
for f in "$G"/custom/mvm/challenges/*.cfg; do
	[[ -e $f ]] || continue
	tf2_install "$f" "$SM/configs/mvm-challenges.new/"
	mvm_challenges=$((mvm_challenges + 1))
done
mvm_guides=0
for f in "$G"/custom/mvm/guide/guide_*.cfg; do
	[[ -e $f ]] || continue
	tf2_install "$f" "$SM/configs/mvm-challenges.new/"
	mvm_guides=$((mvm_guides + 1))
done
as_tf2 rm -rf "$SM/configs/mvm-challenges"
as_tf2 mv -T "$SM/configs/mvm-challenges.new" "$SM/configs/mvm-challenges"
say "titan-mvm-challenges: $mvm_challenges challenge files, titan-mvm: $mvm_guides guide files"
