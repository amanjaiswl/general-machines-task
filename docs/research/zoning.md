# Zoning (Bangkok Comprehensive Plan)

Status key: **P** = checked in a primary source; **S** = secondary only; **?** = unresolved.

## Plan in force
- The **2013 plan (กฎกระทรวงให้ใช้บังคับผังเมืองรวมกรุงเทพมหานคร พ.ศ. 2556)** is in force. It took effect 16 May 2013. **S** (mgronline, Thansettakij)
- The **4th revision is a draft**: its 90-day posting ran from 10 Aug to 9 Nov 2026, and enactment is expected around late 2027. It renumbers the zones and changes FAR, for example draft ย.10 is FAR 5.5. **S** (plan4bangkok.com, Thansettakij Nov 2026)
- **Decision:** use the 2556 plan and label it in the UI.

## Zone values, from the official BMA GIS (queried directly) — P
Source: `cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1` (BMA City Planning Office), fields `LUP_ZONE`, `LUP_FAR`, `LUP_OSR`.

| Zone | FAR | OSR (% of floor area) |
|---|---|---|
| ย.5 / ย.6 / ย.7 | 4 / 4.5 / 5 | 7.5 / 6.5 / 6 |
| ย.8 | 6 | 5 |
| ย.9 | 7 (6 in some subzones) | 4.5 (5) |
| **ย.10** | **8** | **4** |
| พ.1–พ.5 | 5 / 6 / 7–8 / 8 / 10 | 6 / 5 / 4.5–4 / 4 / 3 |

## ย.10 rule text (official PDF linked from the GIS layer, clause 17) — P
- Purpose: very-high-density residential in the inner city, next to the CBD and mass-transit service areas. Subzones ย.10-1 to ย.10-13.
- **FAR ≤ 8 : 1.** If a used plot is later subdivided, all the resulting parts together stay ≤ 8 : 1.
- **OSR ≥ 4%** of total floor area, never below the building-control minimum of unobstructed open space. **≥ 50% of the open space must be permeable, for planting.**
- **Condominiums (อาคารอยู่อาศัยรวม) are not on the restricted-use list.** ย.10 itself adds no road-width condition for a condo. Conditions are attached to other uses: hotels over 80 rooms, commerce over 5,000 m², offices over 10,000 m², and so on.
- Clause 53: in ย.8–ย.10 and พ.2–พ.5, a "public building" that provides public open space or a park gets up to +20% FAR, with added floor area ≤ 5 × the open area. **?** whether a condo counts as a public building. Probably not, so no bonus is applied by default.

## Building-type conditions in ย.10 (clause 17, restricted uses) — P
- Hotel over 80 rooms: not allowed unless on a public road ≥ 12 m right-of-way or within 500 m of a mass-transit station (17(8)).
- Office over 10,000 m² operating area: same exceptions (17(10)).
- Commerce over 5,000 m²: 5,000–10,000 m² needs road ≥ 12 m or the station exception; over 10,000 m² needs road ≥ 16 m or the station exception (17(9)). Not modelled yet.
- Open space for non-residential high-rise: ≥ 10% of land, or 30% if it includes any housing (MR 33 ข้อ 6(2), read in the primary text).

## How zoning combines with building control (condo in ย.10)
- Floor area: GFA ≤ min(8 [zone], 10 [MR 33 ข้อ 5, high-rise]) × plot area = **8 × plot area**.
- Open space: ≥ max(4% × GFA [zone], 30% × land [MR 33 ข้อ 6, high-rise residential]). At full FAR, 4% × 8 × land = **32% of land**, so the zone rule binds. At GFA below 7.5 × land, the 30% rule binds.
- Permeable: ≥ 50% of that open space.

## Caught in verification (for the transcript note)
- The researcher said ย.8–ย.10 "reportedly kept a 10 m road minimum for condos". The ย.10 rule text has no condo condition at all. The road conditions for a condo come from MR 33 ข้อ 2 (12 m frontage on a ≥ 10 m road, for high-rise).
- The researcher couldn't read the zone PDF. Downloading it from the GIS layer's `LAW_URL` and extracting the text worked.
