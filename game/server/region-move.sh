#!/bin/bash
# Copy a titan game server's machine to another Azure region (titantf/titan#1190: eastasia to malaysiawest), held
# out of play until its cutover. Runs on an admin PC with the Azure CLI signed in; nothing here runs in CI.
#   region-move.sh <cmd> <vm> [<vm>...]        vm: the source's Azure name (titan-test-1, titan-mvm-1, titan-mvm-2)
#
#   up        the copy: OS disk <vm>-my-osdisk from the snapshot <vm>-os-my1 (the source's disk, copied to the region
#             by snapshot), VM <vm>-my of the source's size on the prepared NIC <vm>-nic-my (static IP <vm>-ip-my).
#             Before the first boot the NSG <vm>-nsg-my gets the hold rules: no game traffic in, nothing out to the
#             internet, so the copy never lists itself on Steam, reports to the Game API or joins Alchemy while it
#             still has the source's tokens. Then region-hold.sh hold on the copy.
#   selftest  region-hold.sh selftest: srcds starts once with sv_lan 1, the map loads, SourceMod lists the plugins.
#   sync      the source's live state onto the held copy, straight from the source over ssh (rsync, only the
#             changes since the snapshot): /srv/tf2, /srv/titan (secrets included, never printed), /etc/titan,
#             the titan units with their drop-ins and cron files, Alchemy's agent, the plugin updater
#             (plugin-pull: program, sources, state, timer). Then holds again. Stop the source's server first for
#             a final sync (cutover), or sync while it runs to warm the copy up.
#   release   cutover of one server, after a final sync: NSG hold rules off, region-hold.sh release on the copy.
#   hold-net  put the NSG hold rules back (rollback before the DNS change).
#   stop      deallocate the held copy (only disk and IP cost until the cutover); `up` starts it again.
#   status    VM state, IP, NSG rules, region-hold.sh status.
#
# Players reach each server by its DNS name (x1000.titan.tf, mvm.titan.tf, mvm2.titan.tf; DNS only, ttl 60): an
# Azure address stays in its region, so the copy has a new one. Names, ports and the place in the server name stay.
# Cutover, one server at a time in the quiet hour: up (starts it), sync (warm), warn in game, at the map change
# stop the source's titan-tf2-health.timer and titan-tf2-update.timer (both start a stopped server again, #1803 and
# #5396), titan-tf2 and alchemy-agent
# (services only, never the VM), sync (final), release, check the
# server answers on the copy's address, point the DNS name at it, then game-machines.ts (apps/server) gets the new
# address and region. Rollback before the DNS change: hold-net here, start the source's units again. The source's
# VM, disk and NIC go only once the copy is live and joinable through its name.
# Env: AZ (Azure CLI), RG (ryu-gameserver-sea), LOC (malaysiawest), SUFFIX (-my), SSH_USER (titan).
# No address is written to the repo: each one is read from Azure when needed.
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash on Windows: pass Azure resource ids (/subscriptions/...) as they are
AZ=${AZ:-az}; RG=${RG:-ryu-gameserver-sea}; LOC=${LOC:-malaysiawest}; SUF=${SUFFIX:--my}; U=${SSH_USER:-titan}
HERE=$(cd "$(dirname "$0")" && pwd)
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new)
say(){ echo "region-move: $*" >&2; }
# On Windows az is a .cmd, and cmd.exe takes | and ( in a --query for its own: call the Python behind it instead.
AZC=("$AZ"); [[ $AZ != */bin/az.cmd || ! -f ${AZ%/bin/az.cmd}/python.exe ]] || AZC=("${AZ%/bin/az.cmd}/python.exe" -IBm azure.cli)
az_(){ "${AZC[@]}" "$@" --only-show-errors; }
ip_of(){ az_ network public-ip show -g "$RG" -n "$1" --query ipAddress -o tsv | tr -d '\r'; }
src_ip(){ az_ vm list-ip-addresses -g "$RG" -n "$1" --query "[0].virtualMachine.network.publicIpAddresses[0].ipAddress" -o tsv | tr -d '\r'; }
copy_ip(){ ip_of "$1-ip$SUF"; }
on_copy(){ local vm=$1; shift; "${SSH[@]}" "$U@$(copy_ip "$vm")" "$@"; }
hold_cmd(){ local vm=$1; shift; on_copy "$vm" sudo -n bash -s -- "$@" < "$HERE/region-hold.sh"; }
wait_ssh(){ local i; for i in $(seq 30); do on_copy "$1" true 2>/dev/null && return; sleep 10; done; say "$1$SUF: no ssh after 5 min"; exit 1; }

nsg_hold(){
	local n=$1-nsg$SUF
	az_ network nsg rule create -g "$RG" --nsg-name "$n" -n hold-game-in --priority 900 --direction Inbound --access Deny \
		--protocol '*' --source-address-prefixes '*' --destination-port-ranges 27000-27100 -o none
	az_ network nsg rule create -g "$RG" --nsg-name "$n" -n hold-internet-out --priority 900 --direction Outbound \
		--access Deny --protocol '*' --destination-address-prefixes Internet --destination-port-ranges '*' -o none
	say "$n: hold rules on (no game traffic in, no internet out)"
}
nsg_release(){
	local n=$1-nsg$SUF r
	for r in hold-game-in hold-internet-out sync-ssh-in; do az_ network nsg rule delete -g "$RG" --nsg-name "$n" -n "$r" 2>/dev/null || true; done
	say "$n: hold rules off"
}

up(){
	local vm=$1 copy=$1$SUF disk=$1$SUF-osdisk size gb sku st
	st=$(az_ vm get-instance-view -g "$RG" -n "$copy" --query "instanceView.statuses[?starts_with(code,'PowerState')].code|[0]" -o tsv 2>/dev/null | tr -d '\r' || true)
	if [[ -n $st ]]; then
		[[ $st == PowerState/running ]] || { say "$copy: $st, starting"; az_ vm start -g "$RG" -n "$copy" -o none; wait_ssh "$vm"; }
		hold_cmd "$vm" hold; return
	fi
	size=$(az_ vm show -g "$RG" -n "$vm" --query hardwareProfile.vmSize -o tsv | tr -d '\r')
	read -r gb sku <<< "$(az_ disk show --ids "$(az_ vm show -g "$RG" -n "$vm" --query storageProfile.osDisk.managedDisk.id -o tsv | tr -d '\r')" \
		--query "[diskSizeGB,sku.name]" -o tsv | tr '\r\t\n' '   ')"
	[[ $size == Standard_* && $gb =~ ^[0-9]+$ && -n $sku ]] || { say "$vm: could not read size and disk"; exit 1; }
	az_ vm list-skus -l "$LOC" --size "$size" --query "[?name=='$size'].restrictions[?type=='Location']|[0]" -o tsv | grep -q . &&
		{ say "$size is not offered in $LOC for this subscription"; exit 1; }
	nsg_hold "$vm"
	az_ disk show -g "$RG" -n "$disk" -o none 2>/dev/null ||
		az_ disk create -g "$RG" -n "$disk" -l "$LOC" --source "$vm-os-my1" --sku "$sku" --size-gb "$gb" \
			--tags owner=infra purpose=region-move-kl issue=titantf-titan-1190 copy-of="$vm" -o none
	az_ vm create -g "$RG" -n "$copy" -l "$LOC" --attach-os-disk "$disk" --os-type linux --size "$size" \
		--nics "$vm-nic$SUF" --security-type Standard \
		--tags owner=infra purpose=region-move-kl issue=titantf-titan-1190 copy-of="$vm" schedule=held-until-cutover -o none
	say "$copy up in $LOC ($size), waiting for ssh"
	wait_ssh "$vm"
	hold_cmd "$vm" hold
}

# The source pushes to the copy as root with a key made for this move (root's /root/.ssh/region-move on the source,
# a forced sudo rsync on the copy); the copy's NSG lets only the source's address in on ssh while it syncs.
sync_(){
	local vm=$1 sip cip pub units
	sip=$(src_ip "$vm"); cip=$(copy_ip "$vm")
	pub=$("${SSH[@]}" "$U@$sip" 'sudo -n sh -c "test -s /root/.ssh/region-move || ssh-keygen -q -t ed25519 -N \"\" -C region-move -f /root/.ssh/region-move; cat /root/.ssh/region-move.pub"')
	on_copy "$vm" "grep -qF '$pub' ~/.ssh/authorized_keys || echo '$pub' >> ~/.ssh/authorized_keys"
	az_ network nsg rule create -g "$RG" --nsg-name "$vm-nsg$SUF" -n sync-ssh-in --priority 990 --direction Inbound \
		--access Allow --protocol Tcp --source-address-prefixes "$sip" --destination-port-ranges 22 -o none
	read -ra units <<< "$("${SSH[@]}" "$U@$sip" sudo -n bash -s -- units < "$HERE/region-hold.sh" | tr '\r\n' '  ')"
	[[ " ${units[*]} " == *' titan-tf2.service '* ]] || { say "$vm: titan-tf2 is not among the source's enabled units, stopped"; exit 1; }
	say "$vm: rsync to the copy"
	# --delete only inside the trees that are the server's own; system folders get files added or updated.
	"${SSH[@]}" "$U@$sip" sudo -n bash -s -- "$cip" "$U" <<-'EOF'
		set -euo pipefail; cip=$1; u=$2
		R=(nice -n 19 ionice -c3 rsync -aHAXx --numeric-ids --info=stats1 -e "ssh -i /root/.ssh/region-move -o StrictHostKeyChecking=accept-new -o BatchMode=yes -l $u" --rsync-path="sudo -n rsync")
		# Exit 24 (files vanished while copying: a live server's logs, a teammate's scratch folder) is fine.
		rs(){ local s=0; "${R[@]}" "$@" > /tmp/region-move.out 2>&1 || s=$?; grep -v 'file has vanished' /tmp/region-move.out | tail -n 3; ((s == 0 || s == 24)); }
		# Excludes are anchored at the transfer root: /srv/titan is sent as titan/. -x: a mount inside (an overlay
		# a teammate left for a test) stays an empty folder on the copy.
		rs --delete --exclude=/titan/region-move --exclude='*.log.1' --exclude=/tf2/server/tf/core /srv/tf2 /srv/titan "$cip:/srv/"
		rs --delete /etc/titan "$cip:/etc/"
		for d in /etc/alchemy-agent /opt/alchemy-agent /var/lib/alchemy-agent /usr/local/lib/alchemy-console \
			/etc/plugin-pull /usr/local/lib/plugin-pull /var/lib/plugin-pull /var/lib/weapon-config-pull; do [[ ! -d $d ]] || rs --delete "$d" "$cip:$(dirname "$d")/"; done
		[[ ! -e /usr/local/sbin/plugin-pull-rollback ]] || rs /usr/local/sbin/plugin-pull-rollback "$cip:/usr/local/sbin/"
		# A drop-in (titan-tf2.service.d/crash-capture.conf) does not carry its unit's name: each .d folder goes whole.
		F=(); for n in titan alchemy weapon-config sf2- plugin-pull; do F+=(--include="$n*" --include="/$n*.d/**"); done
		rs "${F[@]}" --include='*/' --exclude='*' /etc/systemd/system/ "$cip:/etc/systemd/system/"
		rs /etc/cron.d/ "$cip:/etc/cron.d/"
	EOF
	az_ network nsg rule delete -g "$RG" --nsg-name "$vm-nsg$SUF" -n sync-ssh-in
	hold_cmd "$vm" hold "${units[@]}"
	on_copy "$vm" "sudo -n sh -c 'systemctl daemon-reload; date -u +%FT%TZ > /srv/titan/region-move/synced-at'"
	say "$vm: synced"
}

release(){
	local vm=$1
	nsg_release "$vm"
	hold_cmd "$vm" release
	say "$vm: the copy at $(copy_ip "$vm") is live; point its DNS name there, then game-machines.ts"
}

status(){
	local vm=$1
	echo "== $vm$SUF: $(az_ vm get-instance-view -g "$RG" -n "$vm$SUF" --query "[hardwareProfile.vmSize,instanceView.statuses[1].displayStatus]" -o tsv 2>/dev/null | tr '\t\r\n' '   ')"
	az_ network nsg rule list -g "$RG" --nsg-name "$vm-nsg$SUF" --query "[].[priority,name,direction,access]" -o tsv | sort -n | tr -d '\r' | sed 's/^/  nsg /'
	hold_cmd "$vm" status 2>/dev/null | sed 's/^/  /' || echo "  (no ssh: not running?)"
}

cmd=${1:-}; shift || true
(($#)) || { sed -n '2,/^set -euo/p' "$0" | sed '$d'; exit 2; }
for vm in "$@"; do
	case $cmd in
		up) up "$vm" ;;
		selftest) hold_cmd "$vm" selftest ;;
		sync) sync_ "$vm" ;;
		release) release "$vm" ;;
		hold-net) nsg_hold "$vm" ;;
		stop) az_ vm deallocate -g "$RG" -n "$vm$SUF" -o none; say "$vm$SUF deallocated" ;;
		status) status "$vm" ;;
		*) echo "unknown command: $cmd"; exit 2 ;;
	esac
done
