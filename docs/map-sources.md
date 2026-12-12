# Mappa del Garda: fonti e modello del fondale

## Cosa è misurato e cosa è stimato

| Dato | Fonte | Stato |
|---|---|---|
| Linea di costa, isole, Sirmione | OpenStreetMap, relazione 8569 | misurato |
| Moli, porti, spiagge, scogliere, foci, scivoli | OpenStreetMap (Overpass, entro 300 m dalla riva) → `tools/garda-osm-shore.json` | misurato |
| Rilievo delle montagne e pendenza delle sponde | Copernicus DEM GLO-30, tile N45 E010 | misurato (30 m) |
| Profondità del lago | modello `tools/build_garda.py` | **stimato** |

Non esiste una batimetria aperta del Garda. Il rilievo multibeam dell'Istituto
Idrografico della Marina e il database 3D del progetto dell'Università Cattolica / ISMAR-CNR
non sono scaricabili. Le carte nautiche commerciali non vengono usate né riprodotte.

## Valori pubblicati usati per tarare il modello

- Profondità massima 346 m, media circa 133 m; bacino occidentale (Gargnano–Brenzone) il più profondo.
- Basso lago orientale (Bardolino–Peschiera): massimo circa 80 m, media circa 60 m.
- Rilievo 2010 tra Punta San Vigilio e Sirmione: profondità tra 3,6 e 226 m.
- Sorgente termale Boiola: 17 m di profondità, circa 300 m al largo di Sirmione.
- Sirmione e Peschiera: lastroni e secche molto basse vicino a riva.

Fonti: Wikipedia "Lago di Garda"; notizie della Marina Militare sul rilievo idrografico;
Università Cattolica (progetto 3D del lago); Comunità del Garda; articoli divulgativi
(saperescienza).

## Il modello vicino a riva

Per ogni punto di riva (uno ogni 80 m, 2.397 punti):

1. **Pendenza della sponda** dal DEM a 150/300/500 m nell'entroterra (meno 12 m di
   tolleranza per gli edifici) e sul versante a 1–2 km. Le montagne che cadono a
   picco (Tremosine, Limone, Campione) proseguono ripide sott'acqua; le pianure del basso
   lago restano basse anche in acqua.
2. **Tipo di riva da OSM** entro 45 m: una scogliera rende la riva più ripida, una
   spiaggia allunga la secca, un porto ha acqua subito più fonda, una foce aggiunge un
   conoide di detriti.
3. **Profilo**: una secca fino a 1,5–3 m di profondità, larga da 3 a 180 m, poi la
   pendenza del drop. Tra punti vicini il profilo è interpolato.
4. **Limite di bacino**: la profondità non supera mai la forma generale del bacino
   (tarata sui valori sopra).

Classi di riva: secca ampia, pendio dolce, pendio medio, scalino ripido, parete,
porto/molo, foce.

Verifiche automatiche (`tests/shore-model.mjs`): le pareti sono profonde, Limone
scende in fretta, Sirmione e Peschiera sono secche, la foce del Sarca è riconosciuta,
la distanza di lancio stimata torna con il profilo.

**Il modello serve a scegliere spot e lancio, non a navigare.** Errori di qualche metro
sono normali, soprattutto su secche e foci. Controlla sempre con un piombo.

## Ricostruzione

1. Scarica il tile DEM (circa 43 MB, non è nel repository):
   `https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N45_00_E010_00_DEM/Copernicus_DSM_COG_10_N45_00_E010_00_DEM.tif`
2. `python tools/build_garda.py --dem Copernicus_DSM_COG_10_N45_00_E010_00_DEM.tif`

Lo script rigenera `assets/garda-depth.png`, `assets/garda-land.png`,
`assets/garda-lake-data.js`, `assets/garda-shore.js`, `assets/lake-garda-v7.glb` e i
suoi metadati. La costa viene letta da `assets/garda-lake-data.js`. Non usare il vecchio
`tools/build_lake.py`: sovrascriverebbe i dati con il fondale schematico precedente.

## Licenze

- Copernicus DEM GLO-30: © DLR e.V. 2010-2014 e © Airbus Defence and Space GmbH
  2014-2018, forniti nell'ambito del programma COPERNICUS dall'Unione Europea e dall'ESA.
- OpenStreetMap: © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
  `tools/garda-osm-shore.json` è un estratto del database ed è soggetto alla ODbL.
