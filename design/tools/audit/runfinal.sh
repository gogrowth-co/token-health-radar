#!/bin/bash
# the final checks, side by side: driven checks, page checks at three widths, the measurements most likely to move
t0=$(date +%s); rm -rf ms; mkdir ms
node ninecheck.mjs > nc.log 2>&1 &
for w in 360 390 1440; do node lastcheck.mjs $w > lc-$w.log 2>&1 & done
for th in dark light; do for w in 390 1440; do node measure.mjs ms/$th-$w.json $th $w > ms/$th-$w.log 2>&1 & done; done
wait; echo "$(( $(date +%s)-t0 )) s"; cat nc.log | cut -c1-330; grep -h "BAD\|rror" lc-*.log; grep -hc "^ok" lc-*.log; echo "low/fails/h1 problems:"; grep -hE "low=[1-9]|fails=[1-9]|h1=[^1]" ms/*.log; cat ms/*.log | wc -l
