#!/bin/bash
# Re-creates the Overpass queries used for South Austin (S 1st / S Congress / Ben White / William Cannon).
W=-97.7950; E=-97.7400; S0=30.1880; N0=30.2500
roadq() { cat <<Q
[out:json][timeout:180];
(
 way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street)$"]($1,$W,$2,$E);
 way["highway"="service"]["service"!~"driveway|parking_aisle|alley"]["access"!~"private|no"]($1,$W,$2,$E);
);
out tags geom;
Q
}
bldq() { cat <<Q
[out:json][timeout:180];
(
 way["building"]($1,$W,$2,$E);
 node["shop"]($1,$W,$2,$E);
 node["amenity"~"^(restaurant|cafe|pub|bar|fuel|fast_food|bank|pharmacy|ice_cream|food_court)$"]($1,$W,$2,$E);
 node["natural"="tree"]($1,$W,$2,$E);
);
out tags geom;
Q
}
i=0
for band in "30.1880 30.2190" "30.2190 30.2500"; do set -- $band; roadq $1 $2 > roads_$i.overpass; i=$((i+1)); done
i=0
for band in "30.1880 30.1958" "30.1958 30.2036" "30.2036 30.2114" "30.2114 30.2192" "30.2192 30.2270" "30.2270 30.2348" "30.2348 30.2426" "30.2426 30.2500"; do set -- $band; bldq $1 $2 > bld_$i.overpass; i=$((i+1)); done
