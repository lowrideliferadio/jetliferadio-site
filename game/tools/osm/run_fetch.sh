#!/bin/bash
cd "$(dirname "$0")"
for q in roads_*.overpass bld_*.overpass; do
  o=${q%.overpass}.json
  [ -s $o ] && continue
  ./fetch.sh $q $o
  sleep 3
done
echo ALLDONE
