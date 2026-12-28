#!/usr/bin/env bash
# Runs inside the Android emulator step: a chromedriver that matches the Chrome on the image, then every screen.
set -euo pipefail
V=$(adb shell dumpsys package com.android.chrome | grep -m1 versionName | sed 's/.*=//' | tr -d '\r '); M=${V%%.*}
echo "Chrome on the emulator: $V"
URL=$(curl -fsS https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone-with-downloads.json | python3 -c "import json,sys;d=json.load(sys.stdin)['milestones']['$M']['downloads']['chromedriver'];print([x['url'] for x in d if x['platform']=='linux64'][0])")
curl -fsS -o cd.zip "$URL"; unzip -qo cd.zip
adb reverse tcp:5394 tcp:5394
node design/tools/devices/serve.mjs dist 5394 > serve.log 2>&1 &
./chromedriver-linux64/chromedriver --port=4444 > driver.log 2>&1 &
sleep 3
node design/tools/devices/devices.mjs android shots --name android-pixel-7 --driver http://127.0.0.1:4444 | tee check.log
kill %1 %2 || true
