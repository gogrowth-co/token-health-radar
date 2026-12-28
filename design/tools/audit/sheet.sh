#!/bin/bash
# sheet.sh <dir> <width> <theme> <kind fold|full> <cols> <cellw> <cellh> <out-prefix> <per-sheet>
d=$1; w=$2; th=$3; kind=$4; cols=$5; cw=$6; ch=$7; out=$8; per=$9
F=~/.local/bin/ffmpeg
files=($(ls $d/*.$w.$th.$kind.jpg | sort)); n=${#files[@]}; i=0; k=1
while [ $i -lt $n ]; do
  chunk=("${files[@]:$i:$per}"); args=(); filt=""; j=0
  for f in "${chunk[@]}"; do args+=(-i "$f"); filt+="[$j]scale=$cw:-1,crop=$cw:'min(ih,$ch)':0:0,pad=$cw:$ch:0:0:color=0x333333[v$j];"; j=$((j+1)); done
  # pad to full grid
  rows=$(( (j + cols - 1) / cols )); lay=""; for ((x=0;x<j;x++)); do lay+="$(( (x%cols)*cw ))_$(( (x/cols)*ch ))|"; done
  ins=""; for ((x=0;x<j;x++)); do ins+="[v$x]"; done
  $F -v error -y "${args[@]}" -filter_complex "${filt}${ins}xstack=inputs=$j:layout=${lay%|}:fill=0x111111" -q:v 5 "$out-$k.jpg"
  echo "$out-$k.jpg: $(for f in "${chunk[@]}"; do basename $f | cut -d. -f1; done | tr '\n' ' ')"
  i=$((i+per)); k=$((k+1))
done
