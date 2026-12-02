# Building control rules (Bangkok, condo)

Status key: **P** = checked word for word in a primary text (consolidated copy); **S** = secondary sources only; **?** = unresolved.

Primary texts read (Thai, extracted from PDF):
- MR 33 (B.E. 2535) as amended, ASA consolidated copy updated 2569: https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf
- BMA Building Control Ordinance B.E. 2544, ASA copy: https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf

| # | Rule | Value | Source | Status |
|---|---|---|---|---|
| 1 | High-rise (อาคารสูง) | height ≥ 23.00 m, ground to roof deck (to top of highest-floor wall for gable/hip roofs) | MR 33 ข้อ 1 | P |
| 2 | Extra-large (ขนาดใหญ่พิเศษ) | ≥ 10,000 m² total floor area, or any one floor | MR 33 ข้อ 1 | S |
| 3 | Large (ขนาดใหญ่) | > 2,000 m², or ≥ 15 m tall and > 1,000 m² | BMA ข้อ 5 | S |
| 4 | Road-width height limit | height at any point ≤ 2 × horizontal distance, perpendicular, to the **opposite** edge of the **nearest** public road. Relief: within 100 m of a road ≥ 80 m wide with ≥ 12 m access, measure from that road | BMA ข้อ 49 | P |
| 5 | Building line from road | road < 10 m: 6 m from the road **centreline**; 10–20 m: ≥ 1/10 of road width from the road edge; > 20 m: ≥ 2 m from the road edge | BMA ข้อ 50 | P |
| 6 | High-rise distance to boundaries | outermost edge, above or below ground, ≥ 6.00 m from any neighbour's land **and** any public road (foundations excepted) | MR 33 ข้อ 4 | P |
| 7 | Fire access | unroofed road ≥ 6.00 m wide all around the high-rise / extra-large building | MR 33 ข้อ 3 | P |
| 8 | Site frontage (high-rise / extra-large) | ≤ 30,000 m²: one side ≥ 12.00 m on a public road with right-of-way ≥ 10.00 m, continuing to another road ≥ 10.00 m. > 30,000 m²: same with roads ≥ 18.00 m | MR 33 ข้อ 2 | P |
| 9 | FAR cap (high-rise / extra-large) | ≤ 10 : 1 across all buildings on the plot | MR 33 ข้อ 5 | P |
| 10 | Open space (high-rise residential) | ≥ 30% of the land area | MR 33 ข้อ 6(1) | P |
| 11 | Openings to boundary, not high-rise | ≤ 9 m tall: 2 m; 9–23 m: 3 m | MR 55 ข้อ 50 / BMA ข้อ 54 | S |
| 12 | Parking (Bangkok condo) | max(1 per 120 m² floor area, 1 per unit ≥ 60 m²); bay 2.4 × 5.0 m | MR 7 as amended by MR 41 | S |
| 13 | EIA trigger | ≥ 80 units or ≥ 4,000 m² usable area | NEQA, ONEP | S |

## What this means for the envelope (condo, high-rise case)
- Footprint = plot minus: 6 m from every neighbour boundary and from the road (rule 6), and at least the rule-5 building line on the road side (the larger of the two applies).
- Height at a point is capped by 2 × (distance from that point to the far edge of the road). With the face at setback s from the road edge, the cap at the face is 2 × (W + s), and it rises with distance from the road. That makes a sloped "sky plane", rendered as steps.
- A 6 m fire lane around the building has to fit inside the plot. A 6 m boundary distance already provides that space, so it is a check, not an extra offset.
- Floor area ≤ min(zone FAR, 10) × plot area. Open space ≥ max(zone OSR × floor area, 30% of land).
- A plot that fails rule 8 (frontage or road width) can't host a high-rise at all. The tool must then fall back to a building under 23 m and say why.

## Caught in verification (for the transcript note)
- The researcher flagged the 6 m high-rise boundary distance as "industry practice, clause unknown". The primary text shows it is MR 33 ข้อ 4 and applies to road boundaries too.
- The researcher reported conflicting open-space bases (largest floor vs land area). For high-rise residential, MR 33 ข้อ 6 settles it: 30% of land area.
