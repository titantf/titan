#!/usr/bin/env bash
# What check.mjs of android.yml (#3077) needs around the phone:
#   site      a copy of titan.tf with demo players (scripts/e2e.ts) that thinks
#             it is https://titan.tf, and proxy.mjs, which shows it to the
#             emulator under that name together with a pretend Steam login
#   emulator  a headless Android 13 phone, started and awake
# There is no test account on titan.tf, and the finished app only talks to
# titan.tf. So the emulator gets the copy instead, with a certificate that is
# made for this run, that only this emulator trusts and that ends with it.
# GitHub's Ubuntu runner only: it changes /etc/hosts.
set -euo pipefail
stage="$RUNNER_TEMP/stage"
mkdir -p "$stage"

certificates() {
	openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout "$stage/ca.key" -out "$stage/ca.pem" \
		-subj "/CN=titan.tf test run" -config <(printf '%s\n' '[req]' 'distinguished_name=dn' \
			'x509_extensions=ca' '[dn]' '[ca]' 'basicConstraints=critical,CA:TRUE' \
			'keyUsage=critical,keyCertSign' 'subjectKeyIdentifier=hash')
	openssl req -newkey rsa:2048 -nodes -keyout "$stage/host.key" -out "$stage/host.csr" -subj "/CN=titan.tf"
	openssl x509 -req -in "$stage/host.csr" -CA "$stage/ca.pem" -CAkey "$stage/ca.key" -CAcreateserial \
		-days 2 -out "$stage/host.pem" -extfile <(printf '%s\n' \
			'subjectAltName=DNS:titan.tf,DNS:steamcommunity.com' 'extendedKeyUsage=serverAuth')
	rm "$stage/ca.key"
}

site() {
	certificates 2> /dev/null
	# The copy asks "Steam" whether a login is real: that is proxy.mjs too.
	echo "127.0.0.1 steamcommunity.com" | sudo tee -a /etc/hosts > /dev/null
	sudo sysctl -q -w net.ipv4.ip_unprivileged_port_start=443
	STAGE="$stage" nohup node scripts/release/android/proxy.mjs > "$stage/proxy.log" 2>&1 < /dev/null &
	E2E_SITE_ORIGIN=https://titan.tf NODE_EXTRA_CA_CERTS="$stage/ca.pem" \
		nohup bun scripts/e2e.ts --serve --keep > "$stage/site.log" 2>&1 < /dev/null &
	local pid=$!
	for _ in $(seq 1 210); do
		if curl -fsS -o /dev/null http://localhost:3101/terms 2> /dev/null; then
			curl -fsS --cacert "$stage/ca.pem" --resolve titan.tf:443:127.0.0.1 -o /dev/null https://titan.tf/api/version
			echo "The copy of the site is up."
			return 0
		fi
		kill -0 "$pid" 2> /dev/null || break
		sleep 10
	done
	echo "The site did not start:" >&2
	tail -n 60 "$stage/site.log" "$stage/proxy.log" >&2
	return 1
}

emulator() {
	# Android 13: the last one where a test certificate can join the phone's own.
	local image="system-images;android-33;google_apis;x86_64"
	echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules > /dev/null
	sudo udevadm control --reload-rules
	sudo udevadm trigger --name-match=kvm
	# The image is big and this job needs none of these.
	sudo rm -rf /usr/share/dotnet /opt/ghc /usr/local/.ghcup "$ANDROID_HOME/ndk"
	local tools="$ANDROID_HOME/cmdline-tools/latest/bin"
	(yes || true) | "$tools/sdkmanager" --licenses > /dev/null
	"$tools/sdkmanager" --install emulator platform-tools "$image" > /dev/null
	# avdmanager and the emulator look for the phone in different folders unless told.
	export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
	mkdir -p "$ANDROID_AVD_HOME"
	echo no | "$tools/avdmanager" create avd --name check --package "$image" --device pixel_6
	local adb="$ANDROID_HOME/platform-tools/adb"
	echo "$ANDROID_HOME/platform-tools" >> "$GITHUB_PATH"
	# The key first: an emulator that starts before it exists refuses adb for good.
	mkdir -p "$HOME/.android"
	[ -f "$HOME/.android/adbkey" ] || "$adb" keygen "$HOME/.android/adbkey"
	"$adb" start-server
	# Its own name servers: with the runner's, steamcommunity.com is this run's copy.
	nohup "$ANDROID_HOME/emulator/emulator" -avd check -no-window -no-audio -no-boot-anim \
		-no-snapshot -dns-server 1.1.1.1,8.8.8.8 -gpu swiftshader_indirect -memory 4096 > "$stage/emulator.log" 2>&1 < /dev/null &
	for _ in $(seq 1 120); do
		if [ "$("$adb" shell getprop sys.boot_completed 2> /dev/null | tr -d '\r')" = 1 ]; then
			"$adb" shell input keyevent KEYCODE_WAKEUP
			"$adb" shell wm dismiss-keyguard
			"$adb" shell svc power stayon true
			# "Launcher isn't responding" windows would cover the app.
			"$adb" shell settings put global hide_error_dialogs 1
			# The pixel_6 layout with fewer pixels: the runner draws in software.
			"$adb" shell wm size 720x1600
			"$adb" shell wm density 280
			return 0
		fi
		sleep 5
	done
	tail -n 40 "$stage/emulator.log"
	return 1
}

case "${1:-}" in
	site) site ;;
	emulator) emulator ;;
	*)
		echo "usage: stage.sh site|emulator" >&2
		exit 64
		;;
esac
