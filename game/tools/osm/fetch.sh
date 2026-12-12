#!/bin/bash
# usage: fetch.sh query.overpass out.json  (retries across free Overpass mirrors)
q=$1; out=$2
for i in $(seq 1 40); do
  for u in https://overpass.kumi.systems/api/interpreter https://overpass.private.coffee/api/interpreter; do
    curl -s -G -m 150 -o "$out" --data-urlencode "data@$q" $u
    if head -c 400 "$out" | grep -q '"elements"\|"version"'; then echo "ok $u try $i"; exit 0; fi
  done
  sleep 4
done
echo fail; exit 1
