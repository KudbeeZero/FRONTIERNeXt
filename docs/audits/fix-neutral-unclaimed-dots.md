# Audit — fix/neutral-unclaimed-dots

## Problem
Unclaimed plot dots were coloured by biome. A plot's biome is derived from its latitude
and id (`biomeFromLatitude`), not from the painted planet texture, so the colours
contradicted the map. Sampling the texture under all 21,000 plots (approximate, by pixel
colour): 5,959 of 6,277 plots over sea are labelled land; 946 of 1,264 "water" plots sit
on land.

## Change
Unclaimed dots are one muted colour (`COLOR_UNOWNED`). Owned, battle, selected and
subdivided colours are unchanged. Owner chose this over re-deriving biomes from the map.

## Checklist
- [x] Test written first, failed, then passed.
- [x] `check` exit 0; client 570 passed; server 739 passed / 26 skipped; `build` exit 0.
- [x] Local browser: before and after at near and far zoom.
- [x] Client only; no data, economy or server changes.
- [ ] Not tested on production or on a phone.

## Still open
Plot cards still name a biome that may not match the painting. Changing that means
reassigning biomes, which affects yields and defence.
