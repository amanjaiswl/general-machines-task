# Decision log
Questions are not answered by the company, so every unclear call is recorded here.

| # | Time (h into 48) | Question / ambiguity | Options considered | Decision | Why | Revisit if |
|---|---|---|---|---|---|---|
| 1 | 0.1 | How to ramp up on Bangkok zoning law, building control and site data fast | One sequential deep dive vs. three parallel researchers | Three parallel read-only researchers (zoning FAR/OSR; Building Control Act setbacks/height; site data + browser stack), then cross-check key numbers against primary sources myself | Independent topics, so parallel saves hours; the law numbers drive everything, so they get a second check | A researcher returns conflicting numbers or only secondary sources |
| 2 | 0.2 | Which city plan applies | 2556 plan (in force) vs 4th-revision draft | 2556 plan, labelled in the UI | Draft is not enacted (expected late 2027) and renumbers zones; mixing them would be wrong | The 4th revision is gazetted |
| 3 | 0.3 | Which zone to do properly | ย.10, ย.8, ย.7 | ย.10 (FAR 8, OSR 4%) | Condo-native, central, 13 official polygons, rule text read in full; the sample plot is inside ย.10-7 | Client's plots are elsewhere |
| 4 | 0.3 | Plot fails the high-rise site test (12 m frontage on a ≥10 m road) | Just fail vs. offer a low-rise alternative | Show high-rise designs as FAIL with the reason, and auto-offer a < 23 m design that passes | A developer needs to know what they *can* build, not only what they can't | — |
| 5 | 0.3 | Height cap: ย.10 has none (GIS max height 0) | Invent a cap vs. let FAR and the road sky plane limit height | No absolute cap; height limited by BMA ข้อ 49 (2× distance to far side of road) and by FAR | That is what the law says; the envelope view is truncated just above the tallest design and says so | An aviation or special-area height limit applies to the plot |
| 6 | 0.3 | Is the property line the road edge? | Assume yes vs. ask for road reserve | Road-facing plot edge = road edge; road width = full right-of-way, user-editable | Matches how the rules are written (เขตทาง) | A road-widening line (แนวเวนคืน) affects the plot |
