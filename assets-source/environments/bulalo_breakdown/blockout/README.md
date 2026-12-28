# Bulalord Breakdown

**Layout review 12 · Kalye Mabini · 20 × 20.2 m · Four player starts**

[Mga sandata](../props/mga_sandata.png) · [Editable weapon set](../props/mga_sandata.blend) · [Weapon placements and grips](#mga-sandata)

[7 Evelyn](evelyn.png) · [Tingi](tingi.png) · [Chichirya](chichirya.png) · [Sukli](sukli.png) · [Mga paninda](../props/meryenda.png)

[Semento](bakuran_detail.png) · [Bagong gamit](../props/pangkusina.png) · [Bentilador](bentilador.png) · [Walis at pandakot](panlinis.png) · [Takip-ulam at takure](almusal.png)

[Bakuran](bakuran.png) · [Silong sa kaliwa](silong.png) · [Kaha sa Jollikod](jollikod_stock.png) · [Basyo sa 7 Evelyn](evelyn_stock.png) · [Mga kaha](../props/kaha_set.png) · [Mga basyo](../props/basyo_set.png) · [Tatlong softdrink](../props/bote.png) · [Bote sa hapag](softdrinks.png)

[Kainan](kainan.png) · [Vitrina](estante.png) · [Hapag](table.png) · [Mga monobloc](monobloc.png) · [Plataporma](terrace.png) · [Basuhan](../props/basuhan.png) · [Kutsara at tinidor](../props/pares.png) · [BBQ at itlog](../props/grill.png)

[Jollikod](jollikod.png) · [Refill stand](tubigan.png) · [Galon at baso](../props/tubig.png) · [Poste](poste.png) · [Mga paskil](paskil.png) · [Kalsada](kalsada.png)

[Open the furnished Blender scene](bulalord_breakdown_blockout.blend) · [Kusina](turo_turo.png) · [Ulam](ulam.png) · [Lutuan](lutuan.png) · [Menu](pisara.png) · [Sampayan](sampayan.png) · [Eskinita](eskinita.png) · [Bangketa](bangketa.png) · [Bubong](yero.png) · [Bahay](bahay.png) · [Harapan](harapan.png) · [Arena](arena.png) · [Overhead plan](plan.png) · [Storefront](street.png) · [Turo-turo](counter.png) · [Dining set](table.png)

The arena keeps the name **Bulalord Breakdown**. The roadside tarpaulin reads **Jollikod • Karinderya ni Bulalord** and the menu retains Bulalord’s name. **7 Evelyn** is the sari-sari store to the left. The left-hand aluminum case holds pork barbecue and fried eggs on top, adobo and menudo below. The open right side serves pinakbet and lumpiang Shanghai. The center stays clear for payment and the order cup. The chalkboard also lists kanin, itlog, sinangag and cup noodles. The cup noodles reference the [GMA report](https://www.gmanetwork.com/news/balitambayan/umg/344328/lalaking-naghahanap-ng-bulalo-soup-sa-panaderya-nagwala-nang-bigyan-ng-cup-noodles-na-bulalo-flav/story/). The business names and prices are fictional. The Globe panel is a mock-up based on the supplied sign reference. It does not indicate a sponsorship. Both storefront graphics use the editable print atlas. The [Uratex Classic](https://uratex.com.ph/products/101-classic-chair) informed the molded chair proportions. The bundled lines reference [street wiring in Metro Manila](https://interaksyon.philstar.com/trends-spotlights/2025/03/03/292655/pinoys-cnn-anchor-post-spaghetti-wires/).

The raised terrace on the left has a corrugated iron lean-to with a roll-up bamboo blind, timber supports and folded fascia. The main dining floor is open to the sky. The green and blue shades and their fittings have been removed.

The sloped case and skewer tray draw on this [turo-turo photo](https://heavensniche2.blogspot.com/2012/07/5-reasons-why-people-love-to-eat-in.html). The tucked stools and condiment baskets follow the [dining area in a Makati batchoy shop](https://restaurantguru.com/Kate-and-Kurt-La-Paz-Bachoy-Makati-2). The supplied references informed the double-opening monobloc back, perforated stools and inverted cups.

The open stainless pans and serving utensils take cues from [PhilSTAR Life’s karinderya photos](https://philstarlife.com/news-and-views/303121-karinderyas-meals-become-memories) and [a Bacolod turo-turo](https://bacolodfoodhunters.com/2023/06/15/mama-doods-point-point-joint-authentic-delicious-filipino-carinderia-food-in-bacolod/). For the curbside poles, longitudinal wire bundles and individual service drops, see [Meycauayan](https://commons.wikimedia.org/wiki/File%3A01512jfSaluysoy_Calvario_Meycauayan_Bulacan_Barangay_Roadsfvf_06.jpg) and [Quezon City](https://commons.wikimedia.org/wiki/File%3A9298Tandang_Sora%2C_Quezon_City_Landmarks_Roads_Attractions_02.jpg). The map uses original models and hand-drawn stroke paths. Reference photos are excluded from the files.

For the store, the barred selling window, small pass-through and shelf stock reference [CGAP’s Philippine storefront photo on page 12](https://www.cgap.org/sites/default/files/researches/documents/Working-Paper-Using-Behavioral-Science-Apr-2016.pdf#page=12) and [a Manila sari-sari store](https://www.financeasia.com/article/start-up-success-the-philippines-emerges/481566). The telecom print and load placards draw on the user’s signage photos and [storefront advertising documented in the Philippines](https://phlinguisticlandscape.blogspot.com/2021/01/plastic-barrier-ads-and-sari-sari.html).

## For teammates

- **[Furnished GLB](../../../../apps/client/public/assets/maps/bulalord_breakdown_furnished.glb)** opens with 239 separate pickups, including seven weapons, a parked e-bike and twelve embedded textures. Each pickup has its own node, transform and support metadata. Instances of a model share mesh data. Skip spawning a second set of pickups when using this file.
- **[Modular GLB](../../../../apps/client/public/assets/maps/bulalord_breakdown_blockout.glb)** includes the environment, spawn points and empty placement nodes for the separate prop files. Choose one map file per scene.
- Both maps use the same spawn coordinates, kitchen layout, road and vehicle lane. The canal is now 1.52 m across. Its outside wall ends at Z +11.2. Update any external bounds independently.

## Inspect the assets

Open **Bulalord Breakdown.html** in the review archive using a browser with WebGL 2. The viewer embeds the map and models. Select **Download GLB** for a self-contained copy of the furnished map. The viewer starts at **7 Evelyn**. Select **Tingi** for the display, **Chichirya** for the hanging packets or **Sukli** for the counter. **Semento** shows the courtyard surface. Select **Bentilador** at the stove, **Panlinis** at the back wall or **Almusal** for the worktop. **Bakuran** shows the storefronts. Pick **Kaha** for the stock beside the Jollikod refill stand, **Basyo** for 7 Evelyn or **Softdrinks** for a close-up of the three full bottles. **Plan** shows the four starts with the terrace roof hidden. Use **Props** to inspect individual models.

The GLBs contain visual meshes and placement markers. Pickup behavior, vehicle damage, canal transport, ring-outs and break triggers belong to the gameplay team. The road and canal dimensions below are proposals for that handoff.

## Layout for Three.js

The [map GLB](../../../../apps/client/public/assets/maps/bulalord_breakdown_blockout.glb) uses meters and Y-up. Bounds are X −10 to +10 and Z −9 to +11.2. The four spawn markers are at floor level, Y = 0. Read local +Z as the facing direction after applying each marker’s world rotation.

### Bulalord opening positions

| Marker | X | Z | Faces | Intro assignment |
| --- | ---: | ---: | --- | --- |
| Spawn_01 | −0.95 | −3.88 | +X | Left in the street view, complaining about the order |
| Spawn_02 | +0.95 | −3.88 | −X | Right in the street view, receiving the complaint |
| Spawn_03 | −4.35 | +2.20 | Center court | Additional player |
| Spawn_04 | +4.35 | +2.20 | Center court | Additional player |

Both participants stand outside the counter, 1.90 m apart, with the same positions available when the intro ends. The space from the payment sign to center court is clear.

The first two markers have glTF extras `introRole` (respectively `complainant` and `respondent`) and `faces` (the other marker's name). Slots identify locations. The team handling player selection can assign any two distinct characters to them. No characters, animation, audio, cutscene, scripted camera or selection logic ship with the map.

The order is `cup_noodles_08` with `introProp = order` at (0, 1.017, −5.53). Use that existing pickup for the intro. Its location is centered between the two serving racks above **BAYAD DITO**.

For a reference shot facing the counter from the dining area, a clear viewing point is (0, 1.55, −0.80), looking toward (0, 1.38, −3.88). The [layout image](harapan.png) uses a higher angle to show the floor marks. These are staging references only.

| Area | Placement | Review intent |
| --- | --- | --- |
| Kitchen | Back, negative Z | Access on both sides of the tiled counter. Plan view hides the awning. |
| Dining floor | Center | Four tables along the open sides and two under the terrace roof. The center aisle stays open. |
| Terrace | X −10 to −6.4, Y 0.4 | Three independent bays and two ramps |
| Eskinita | East side | Piko chalk marks and a crossing at the street end |
| Road | Z 4.86 to 9.50 | The roadway is 4.64 m wide. Both poles stand at Z 4.535, X ±9.57, on the shop side of the road. Vehicle travels toward +X along Z 7.18. |
| Canal | Z 9.51 to 11.03 | Surface near Y −0.67. Suggested current is 3.22 m/s toward +X. The spillway begins at X 10. |

## Load the assets

The modular file holds 48 environment meshes, 239 empty pickup nodes, four starts and three vehicle markers. Furniture and loose items stay separate. Use each placement node’s transform once. Read its glTF extras as `node.userData.kind` and `node.userData.support` in Three.js. Load each model once from [props](../../../../apps/client/public/assets/props/) and share geometry across instances. The support value names the immediate surface or prop. Keep the full node quaternion, including the flipped cups. The placement nodes are siblings with absolute placement in the map's local coordinates. Do not apply a second table offset.

### Mga sandata

![Seven household pickups for Bulalord Breakdown](../props/mga_sandata.png)

Each weapon has one floor placement. The center aisle, player starts and vehicle lane stay clear. The Baguio broom beside the kitchen dustpan remains a separate prop, `walis_tambo_01`. Only the blue-handled broom at the front counter has the weapon flag.

| Model | Placement | Grip | Triangles |
| --- | --- | --- | ---: |
| [Hanger](../../../../apps/client/public/assets/props/hanger.glb) | Below the sampayan, near the green crate | Center of the bottom rail | 2,264 |
| [Tsinelas](../../../../apps/client/public/assets/props/tsinelas.glb) | Foot of the street-side terrace ramp | Heel | 3,368 |
| [Walis Tambo](../../../../apps/client/public/assets/props/walis.glb) | Against the kitchen counter | Blue shaft | 9,206 |
| [Walis Tingting](../../../../apps/client/public/assets/props/walis_tingting.glb) | Against the eskinita wall by the liga posters | Below the tie | 4,376 |
| [Dos por Dos](../../../../apps/client/public/assets/props/dos_por_dos.glb) | Along the wooden terrace | Unmarked end | 2,011 |
| [Sinturon](../../../../apps/client/public/assets/props/sinturon.glb) | Beside the right dining set | Strap near the buckle | 2,532 |
| [Tabo](../../../../apps/client/public/assets/props/tabo.glb) | In front of the counter near the refill area | Molded handle | 3,652 |

Filter map nodes by `node.userData.weapon === true`. Read `displayName` for the label and `grip` for a suggested hand position in **local glTF meters**, in X, Y, Z order. Use `node.localToWorld(new THREE.Vector3(...node.userData.grip))` after attaching the node. Preserve the full transform for both leaning brooms. Each standalone GLB contains one pickup. Keep the leather and brass together under the sinturon root. The grip is a point only. The map supplies no collision bodies, damage rules or attack animations.

The [Blender source](../props/mga_sandata.blend) stages the seven meshes for the group render. To export one, duplicate it, clear its location and rotation, and export the selected mesh with custom properties, Y-up and the active Paint colors. The group render and studio lights stay out of the game. The `grip` array already uses glTF axes.

The supplied photos guided the notched plastic hanger, three-color rubber sole, raised red strap, woven arc and flowered handle. [CulturEd](https://philippineculturaleducation.com.ph/bunot-at-walis/) describes the fan-shaped tambo and the tied coconut midribs of a tingting. [Sablan’s broom makers](https://www.sunstar.com.ph/amp/story/baguio/feature/sablans-soft-brooms) informed the golden grass texture. The [dos por dos](https://diksiyonaryo.ph/list/dos) keeps a square section, widened from 5.08 to about 6.6 cm for visibility. The [Philippine water dipper](https://coconuts.co/manila/news/plastic-manufacturer-ororcan-one-ups-mujis-viral-water-dipper-with-treasure-filled-tabo/) informed the bowl and angled handle. The Mabini lumber stamp and Agos label are original designs.

### 7 Evelyn

- The [store set](../props/tingi.blend) contains 13 reusable models. The furnished map uses the [original print sheet](../textures/tingi.png) for the wrappers, jars, small signs and shelf stock. The individual textured GLBs include only the artwork they use.
- All 32 new placements have `site = 7 Evelyn`. Each of the 18 snack packets and eight strips has its own node with `support = evelyn_clips`. One strip holds four sachets. The four jars, change dish and 5 kg scale use `support = evelyn_counter`. Each jar includes its contents and the coins stay on the dish. The grille, clips, signs and stock on the back shelves are fixed scenery. The selling window stays open in the middle.
- The arrangement of hanging packets draws on [Nhan’s Sari-Sari Store](https://nhanssarisaristore.weebly.com/products.html) and [this storefront photo from ABS-CBN](https://www.abs-cbn.com/business/07/17/20/coca-cola-dti-launch-sari-sari-store-carinderia-assistance-program). The counter jars follow [High Emprise’s store photos](https://highemprise.wordpress.com/2015/07/24/the-philippines-sari-sari-store/). The scale uses the tray and dial proportions of [a Philippine 5 kg tabletop scale](https://shop.timbangan.ph/shop/ftf-5j-fuji-dial-table-scale-5-kg-x-20-g-flat-plate-662?order=list_price+asc). All package designs are original.

### Semento and kitchen equipment

- The [concrete](../textures/semento.png) is one continuous texture across the level courtyard and alley. Expansion joints, branching cracks, concrete repairs, wash marks, chair scrapes and traces of the old free-throw lane are painted into the surface. They have no height or collision data. The previous 200 pickup placements and all four spawn transforms are unchanged.
- The [kitchen set](../props/pangkusina.blend) contains five separate meshes. Each exports with its base pivot at zero. The 1.30 m **Amihan** fan is a static pickup with its cable wound up. The walis leans against the wall beside the pandakot. The takure and the red cover both rest on the worktop. The cover surrounds the silog plate with a gap. It can be lifted separately.
- The three blades, push buttons and low rectangular base reference a [Philippine pedestal fan](https://shopee.ph/Asahi-GQ-6046-Stand-Fan-16-inches-i.322228543.9484794515). The fictional Amihan badge is original. The woven stripes and curved binding reference [Baguio market brooms](https://shopee.ph/Baguio-City-Walis-Tambo-%28broom%29-i.12256697.21927512027) and [the weavers of Sablan](https://www.sunstar.com.ph/amp/story/baguio/feature/sablans-soft-brooms). The wooden handle follows a [local example of a tin dustpan](https://www.positivelyfilipino.com/gemma/waking-up-in-the-philippines). The curved spout and wire bail reference an [aluminum takure](https://shopee.ph/Ordinary-Tea-Water-Kettle-12-16-18-20-22-24-26cm-i.422590396.15770852996). The [vented cover](https://shopee.ph/PINK-Round-Food-Cover-%2836cm%29-i.727905960.19389504069) inspired the open slits and folding handle shape. No reference photos or third-party branding were added to the models.

### Kaha and basyo

- Each site has one red [stock crate](../props/kaha.blend) and one green crate for returns. Jollikod has nine full bottles and seven empties by the refill stand. At 7 Evelyn, fifteen full bottles and five empties sit outside the selling window. Nine more full bottles sit on tables. The red and green cases use the same [print atlas](../textures/kaha.png).
- Each of the 36 bottles in a case is an independent node. Its `support` names the case, `site` identifies the store, `slot` identifies a position within the case from 0 to 23 and `emptyBottle` distinguishes a return. Preserve the map transform when attaching or detaching a bottle. The crate and bottles are siblings. The bed is 18 mm above the base with six columns and four rows on a 74 mm pitch.
- The three returnable bottles have separate floor pivots and a common [label atlas](../textures/etiketa.png). **Boka-Bola** carries “Puro bola”, **Loyal** carries “Laging tapat” and **Ispride** carries “Lunukin mo!” All three names and labels are fictional. Full bottles include a crown cap. The [empty bottles](../props/basyo.blend) have open necks and share a [scuffed glass texture](../textures/basyo.png). No break trigger, projectile logic or damage data is baked into the model.

### Serving and seating

- The vitrina is a fixed fixture with transparent front and side panes. Its open back faces the kitchen. Each tray and its contents form one pickup. The two upper pans use support `vitrina`, the four lower pans use `display`.
- Each cup rack and basket has its own node. For example, a cup points to `basuhan_01` and that rack points to `Table_01`. Resolve support chains when moving a parent. Each cup rests upside down on a small internal ring. Bottles rest on the basket floor. The sauce dish includes its calamansi and chili. Cutlery items have individual pivots.
- Three molded tables and three wooden tables have the same 1.385 × 0.805 m footprint and 0.76 m top height. The patterned cover belongs to its wooden table. The [mantel print](../textures/mantel.png) is embedded in the furnished map and both wooden table files.
- The new GLBs use floor-level origins and meters. The chair seat is approximately 0.435 m high, the stool 0.43 m. Blender staging objects are for scale and comparison.

### Pickup inventory

The seven [weapon pickups](#mga-sandata) above complement the 232 items below.

| Kind | Count | Model | Blender source |
| --- | ---: | --- | --- |
| keso_ko | 5 | keso_ko.glb | [Tingi](../props/tingi.blend) |
| pusit | 4 | pusit.glb | [Tingi](../props/tingi.blend) |
| kropek | 4 | kropek.glb | [Tingi](../props/tingi.blend) |
| kornak | 5 | kornak.glb | [Tingi](../props/tingi.blend) |
| gising | 2 | gising.glb | [Tingi](../props/tingi.blend) |
| bula | 2 | bula.glb | [Tingi](../props/tingi.blend) |
| kinis | 2 | kinis.glb | [Tingi](../props/tingi.blend) |
| timpla | 2 | timpla.glb | [Tingi](../props/tingi.blend) |
| garapon_kendi | 1 | garapon_kendi.glb | [Tingi](../props/tingi.blend) |
| garapon_biskwit | 2 | garapon_biskwit.glb | [Tingi](../props/tingi.blend) |
| garapon_yema | 1 | garapon_yema.glb | [Tingi](../props/tingi.blend) |
| sukli | 1 | sukli.glb | [Tingi](../props/tingi.blend) |
| timbangan | 1 | timbangan.glb | [Tingi](../props/tingi.blend) |
| stand_fan | 1 | stand_fan.glb | [Pangkusina](../props/pangkusina.blend) |
| walis_tambo | 1 | walis_tambo.glb | [Pangkusina](../props/pangkusina.blend) |
| pandakot | 1 | pandakot.glb | [Pangkusina](../props/pangkusina.blend) |
| takure | 1 | takure.glb | [Pangkusina](../props/pangkusina.blend) |
| takip_ulam | 1 | takip_ulam.glb | [Pangkusina](../props/pangkusina.blend) |
| kaha_bola | 2 | kaha_bola.glb | [Kaha](../props/kaha.blend) |
| kaha_basyo | 2 | kaha_basyo.glb | [Kaha](../props/kaha.blend) |
| basyo_bola | 6 | basyo_bola.glb | [Basyo](../props/basyo.blend) |
| basyo_ispride | 3 | basyo_ispride.glb | [Basyo](../props/basyo.blend) |
| basyo_loyal | 3 | basyo_loyal.glb | [Basyo](../props/basyo.blend) |
| boka_bola | 17 | boka_bola.glb | [Boka-Bola](../props/bote.blend) |
| loyal | 8 | loyal.glb | [Loyal](../props/bote.blend) |
| ispride | 8 | ispride.glb | [Ispride](../props/bote.blend) |
| table_mantel | 3 | table_mantel.glb | [table_mantel](../props/table_mantel.blend) |
| stool_cream | 3 | stool_cream.glb | [bangko](../props/bangko.blend) |
| basuhan | 3 | basuhan.glb | [basuhan](../props/basuhan.blend) |
| baso_manga | 5 | baso_manga.glb | [basuhan](../props/basuhan.blend) |
| baso_rosas | 4 | baso_rosas.glb | [basuhan](../props/basuhan.blend) |
| baso_asul | 5 | baso_asul.glb | [basuhan](../props/basuhan.blend) |
| baso_dayap | 4 | baso_dayap.glb | [basuhan](../props/basuhan.blend) |
| sawsawan_basket | 3 | sawsawan_basket.glb | [basuhan](../props/basuhan.blend) |
| suka | 3 | suka.glb | [basuhan](../props/basuhan.blend) |
| ulam_bbq | 1 | ulam_bbq.glb | [grill](../props/grill.blend) |
| ulam_itlog | 1 | ulam_itlog.glb | [grill](../props/grill.blend) |
| kutsara | 4 | kutsara.glb | [pares](../props/pares.blend) |
| tinidor | 4 | tinidor.glb | [pares](../props/pares.blend) |
| sawsawan | 3 | sawsawan.glb | [pares](../props/pares.blend) |
| chair | 8 | monobloc_chair_intact.glb | [Monobloc](../props/monobloc_chair.blend) |
| table | 3 | dining_table_intact.glb | [Dining table](../props/dining_table.blend) |
| cup_noodles | 14 | cup_noodles.glb | [Kusina](../props/kusina.blend) |
| sauce_bottle | 8 | sauce_bottle.glb | Kusina |
| kaldero | 3 | kaldero.glb | Kusina |
| serving_tray | 1 | serving_tray.glb | Kusina |
| water_pitcher | 4 | water_pitcher.glb | Kusina |
| frying_pan | 1 | frying_pan.glb | [Palengke](../props/palengke.blend) |
| plastic_crate | 4 | plastic_crate.glb | Palengke |
| plant | 4 | plant.glb | Palengke |
| ulam_adobo | 1 | ulam_adobo.glb | [handaan](../props/handaan.blend) |
| ulam_menudo | 1 | ulam_menudo.glb | [handaan](../props/handaan.blend) |
| ulam_pinakbet | 1 | ulam_pinakbet.glb | [handaan](../props/handaan.blend) |
| ulam_shanghai | 1 | ulam_shanghai.glb | [handaan](../props/handaan.blend) |
| sandok | 3 | sandok.glb | [hapag](../props/hapag.blend) |
| plato | 7 | plato.glb | [hapag](../props/hapag.blend) |
| silog | 4 | silog.glb | [hapag](../props/hapag.blend) |
| blue_jug | 3 | blue_jug.glb | [tubig](../props/tubig.blend) |
| baso_inox | 9 | baso_inox.glb | [tubig](../props/tubig.blend) |
| baso | 6 | baso.glb | [hapag](../props/hapag.blend) |
| rice_cooker | 1 | rice_cooker.glb | [gamit](../props/gamit.blend) |
| water_jug | 1 | water_jug.glb | [gamit](../props/gamit.blend) |
| kubyertos | 2 | kubyertos.glb | [gamit](../props/gamit.blend) |
| kape | 3 | kape.glb | [kape](../props/kape.blend) |
| stool_red | 3 | stool_red.glb | [bangko](../props/bangko.blend) |
| stool_green | 4 | stool_green.glb | [bangko](../props/bangko.blend) |

The blue rectangular refill jugs and steel tumblers are separate nodes. The orange insulated dispenser remains `water_jug`. Two blue jugs and two tumblers sit on the fixed stand, with `support = water_stand`. The third jug sits beside 7 Evelyn. The other steel cups are on dining tables and the service counter.

Each filled tray travels as one unit with its food. Plates, glasses, pots, utensils in a caddy, ladles and each strip of four coffee sachets have their own placement nodes. The barred display stock, posters, signs, water stand, pole hardware, serving racks, stove, menu frame, light fixtures, clips, walls, damage marks and pegged laundry are part of the scenery. A strip with support `clips` is suspended by its upper tab. Its origin is at the bottom for use as a loose prop.

[Food trays](../props/handaan.png) · [Place settings](../props/hapag.png) · [Counter appliances](../props/gamit.png) · [Stools](../props/bangko.png)

- **Blender 5.2** uses metric units. Keep the Paint vertex colors. Exclude the arena's review and studio collections 90 and 99 from exports. The furniture previews share local mesh data. The [signage and poster atlas](../textures/karatula.png), [weathered plaster](../textures/palitada.png), [street](../textures/kalye.png), [courtyard](../textures/semento.png), [yero atlas](../textures/yero.png), [menu](../textures/menu.png) [store packaging](../textures/tingi.png) and [wall paint](../textures/bakod.png) are packed in the Blender scene and embedded in both GLBs. Use Material Preview for the textured roof in Blender. Edit the shared signage atlas in place to change either name while retaining its UVs. Preserve UVs and vertex colors on export. No external downloads or physics bodies are required.
- **Selective destruction** uses `monobloc_chair_broken.glb`, `dining_table_broken.glb`, [`table_mantel_broken.glb`](../../../../apps/client/public/assets/props/table_mantel_broken.glb) and `plastic_crate_broken.glb`. Each has three pieces in assembled positions. Copy the intact world transform to the broken root, then preserve each child’s world transform when detaching. [Mantel pieces](../destruction/table_mantel_broken.png) · [Chair pieces](../destruction/monobloc_chair_broken.png) · [Table pieces](../destruction/dining_table_broken.png)
- **E-bike** uses [ebike.blend](../props/ebike.blend) and `ebike.glb`. The three wheels have independent axle pivots. Use Ebike_Entry and Ebike_Exit for the lane. Ebike_Preview is the parked review pose.
- **Water** uses Kanal_Current and Kanal_Foam. The latter holds static flecks. Hide it when running the animated water material. The viewer shows flow toward the open end.

## Checks

The overview, floor plan, dining floor and both stock locations are WebGL captures of the furnished GLB. The standalone crate and bottle stills are Blender renders. The viewer’s download matches the exported GLB byte for byte.

Both maps and 78 standalone prop GLBs passed Khronos glTF validation with zero errors and zero warnings. A clean Blender import of the furnished file recovered 239 pickup meshes, four spawn markers and twelve packed textures. The modular environment has 79,365 triangles. The furnished scene has 573,402 triangles across 291 mesh nodes including the e-bike. Sharing mesh data reduces file size. Profile draw calls and frame times on the target devices before integrating the full scene.

Run `node --test tests/weapon-spawns.test.mjs` from the repository root to compare markers, mesh data, grips, ground contact and clearance from player starts. Placement checks on the furnished map found floor contact for all seven weapons and no intersections with surrounding scenery or other props. The nearest weapon bounds were 0.94 m from a player start.

The previous layout passed a same-facing coplanar triangle overlap test. Checks of 7,636 contact samples found all 232 original items supported. Some bases touch shallow painted floor details or seams up to 4.4 mm above the base surface. The three coffee strips at Jollikod meet the undersides of their clips. No loose object crosses the proposed vehicle lane at load time.

The kitchen passed 1,275 vertical probes to 2 m above the floor along an 8.4 × 1.33 m strip behind the counter. The open center passed 551 vertical clearance probes over a 4.14 × 7.48 m grid. The cases passed 288 upward probes above the bottles. Each bottle in a case was moved independently in an offline geometry test, then restored. None of its neighbors moved.

Static probes cleared the four starts, paths to center, opening sightlines and both initial camera pullback paths. Actual character clearance, pickup behavior and gameplay performance still need testing with the team's rigs and systems.
