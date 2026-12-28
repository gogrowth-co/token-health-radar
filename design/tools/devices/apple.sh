#!/usr/bin/env bash
# apple.sh <yes|""> "<name>=<device type>;...": desktop Safari and its engine when asked, then each simulator in turn. One failure does not stop the rest.
set -uo pipefail
bad=0; touch check.log
node design/tools/devices/serve.mjs dist 5394 > serve.log 2>&1 &
# the Mac's own connection, every 10 seconds: a page that waits for data can then be told from a machine that lost its network
(while true; do echo "$(date -u +%H:%M:%S) $(curl -s -o /dev/null -m 9 -w 'db %{http_code} %{time_total}s' https://$(grep -oE '[a-z0-9]+\.supabase\.co' src/integrations/supabase/client.ts | head -1)/auth/v1/health) $(curl -s -o /dev/null -m 9 -w 'web %{http_code} %{time_total}s' https://assets.coingecko.com/)"; sleep 10; done) > net.log 2>&1 &
if [ -n "$1" ]; then
  sudo safaridriver --enable; safaridriver -p 4444 > safaridriver.log 2>&1 & sleep 3
  node design/tools/devices/devices.mjs safari shots --name safari --sizes 1440x900 2>&1 | tee -a check.log || bad=1
  export PW_DIR=$(mktemp -d); (cd "$PW_DIR" && npm init -y > /dev/null && npm install playwright@1.59.1 --no-audit --no-fund > /dev/null && npx playwright install webkit > /dev/null)
  node design/tools/devices/devices.mjs webkit shots --name webkit --sizes 1440x900,1024x768 2>&1 | tee -a check.log || bad=1
fi
[ -z "$2" ] && exit $bad
npm install -g appium@3 --no-audit --no-fund && appium driver install xcuitest || exit 1
sudo xcode-select -s "$(ls -d /Applications/Xcode_26*.app | sort -V | tail -1)"; xcodebuild -version | head -1
# Appium drops a quiet connection after 10 minutes; a slow Mac needs longer than that for its first start
appium --port 4723 --keep-alive-timeout 5400 --log-level info > appium.log 2>&1 &
for i in $(seq 30); do curl -sf http://127.0.0.1:4723/status > /dev/null && break; sleep 2; done
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,sys;r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['platform']=='iOS'];r.sort(key=lambda x:[int(n) for n in x['version'].split('.')]);print(r[-1]['identifier'])")
IFS=';' read -ra LIST <<< "$2"
for d in "${LIST[@]}"; do
  name=${d%%=*}; UDID=$(xcrun simctl create "$name" "${d#*=}" "$RT") || { bad=1; continue; }
  xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b > /dev/null
  xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100
  node design/tools/devices/devices.mjs ios shots --name "$name" --udid "$UDID" --driver http://127.0.0.1:4723 ${TAPS_ONLY:+--taps} 2>&1 | tee -a check.log || bad=1
  xcrun simctl shutdown "$UDID"
  # a browser that crashed on a page leaves a report: keep it, or "Safari is not running" cannot be told from a slow Mac
  mkdir -p shots/crash; find ~/Library/Logs/DiagnosticReports "$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/Logs/CrashReporter" -type f \( -iname '*safari*' -o -iname '*webkit*' \) -newer serve.log -exec cp {} shots/crash/ \; 2>/dev/null
  echo "crash reports: $(ls shots/crash | wc -l | tr -d ' ')" | tee -a check.log
done
exit $bad
