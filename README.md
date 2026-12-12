# Garda Lure · versione 10.7

Interfaccia in italiano per scegliere una tecnica di pesca sul Garda.

- 44 tipi di esca: 20 hard bait e 24 combinazioni compatibili di montaggio
  e gomma, senza marche. Le 150 misure di base generano 244 profili montati
  e rigidi, con pesi adattati allo scenario.
- Varianti floating, suspending, sinking e deep distinte.
- Sagome low poly e 7 pesci. Tredici nuovi asset distinguono palette deep e
  shallow, soft shad costolato, swimbait liscio e gomme senza montaggio fisso.
  Le livree multicolore dipendono da esca, target, foraggio, luce, vento,
  struttura e limpidezza: argento/oro/rame per metalli, blu/argento con ventre
  bianco, oliva/perla, persico, perla, firetiger, pumpkin o nero/blu.
  Il persico per il luccio è una scelta contestuale, non una regola fissa.
- Sette montaggi per gomme: jig head, drop shot, Texas, Carolina, Ned, wacky
  e weightless. Compatibilità di forma, taglia, quota, peso montato e canna.
  Le combinazioni gomma + montaggio competono automaticamente con le esche
  rigide nella classifica. Nessuna selezione preventiva del montaggio.
  Ogni scheda contiene tre vignette low poly con recupero, pause e montaggio
  adattati allo scenario. Il filtro per tipo serve solo a esplorare i risultati.
- Flusso: pesce, zona/struttura, giorno/ora, acqua e potenza della canna.
  Specie e taglia sono sempre visibili. Meteo e acqua, quota, distanza, casting
  esatto e lenza sono regolabili. L’attività osservata è facoltativa nelle regolazioni avanzate. Il montaggio viene consigliato dall’app;
  la piombatura automatica può essere sostituita con un peso manuale.
  Fino a sei dimensioni per tipo, nei limiti del montaggio consigliato.
- Consigli con score, classifica completa filtrabile, confronto di tutte le
  misure, sette componenti del punteggio nella scheda, zone e mappe 2D/3D.
- Interfaccia ispirata a Liquid Glass, con contrasto, tastiera, movimento ridotto
  e fallback per browser senza backdrop-filter.

## Aprire o pubblicare

Dalla cartella del repository: `python3 -m http.server 8765 --bind 127.0.0.1`,
poi aprire `http://127.0.0.1:8765/`.
Per pubblicare, caricare l'intera cartella su un hosting statico HTTPS
(istruzioni in `README_DEPLOY.md`).

## Immagini

Gli asset finali si trovano in `assets/illustrations/`. Sono PNG con trasparenza,
generati con lo strumento integrato ImageGen. `assets/illustrations/prompts.json`
registra gli asset originali; `assets/illustrations/v8-prompts.json` registra
i tredici nuovi prompt e i riferimenti. Alcune livree sono native nella bitmap;
le altre usano maschere cromatiche SVG che conservano ventre bianco, metallo
e sfaccettature. Lo spybait usa un PNG ImageGen nello stesso stile low poly 3D degli altri
asset, con due eliche e senza paletta. Prompt e riferimenti: `assets/illustrations/spybait-prompts.json`.
Le vignette sono SVG dinamici con queste immagini e
geometrie di amo, piombo, lenza e frecce. Gli scarti di stile precedenti alla
richiesta low poly non sono inclusi.

## Mappe (pensate per chi pesca da riva)

La scheda **Mappa** ha tre viste:

- **Mappa**: carta 2D con rilievo vero delle montagne, isobate stimate, moli e
  porti OSM. La fascia colorata lungo la riva indica quanta acqua trovi a 30 m di
  lancio (sotto 2 m, 2–5, 5–10, oltre 10 m). Tocca la riva per la scheda dello spot.
- **Lago 3D**: tutto il lago con le montagne (Copernicus DEM) e il fondale, ×2 in
  verticale, con i nomi dei paesi. Si inquadra da solo anche sullo schermo del telefono.
- **Spot 3D**: 260 m attorno al punto scelto, con anelli a 10/20/30/40/60 m di
  lancio e la profondità su ciascuno.

La scheda dello spot dà la profondità a 10–60 m, il profilo del fondale, quanto
lanciare per arrivare a una certa profondità e il tipo di riva. **Usa nei consigli**
porta zona, struttura, fondale e distanza nel motore dei consigli.

**Le profondità sono stimate.** Non esiste una batimetria aperta del Garda: il rilievo
multibeam dell'Istituto Idrografico e il database 3D dell'Università Cattolica non
sono pubblici. Il modello unisce la pendenza delle sponde (Copernicus GLO-30), il tipo
di riva da OpenStreetMap e i valori pubblicati (346 m max, ecc.). Controlla sempre con
un piombo. Dettagli, fonti e licenze: [`docs/map-sources.md`](docs/map-sources.md).

Ricostruzione: `python tools/build_garda.py --dem <Copernicus_N45_E010.tif>`
(NumPy, SciPy, Pillow, tifffile, imagecodecs). Il viewer model-viewer locale mantiene
la sua licenza Apache 2.0 in `vendor/`.

## Logica e verifiche

`assets/lure-types.js` contiene la tassonomia generica; non c'è più il database
commerciale. `assets/recommendation-engine.js` gestisce montaggi, profondità,
casting, vegetazione e ordinamento. `assets/simple-fishing.js` gestisce il nuovo
flusso visivo; `assets/garda-map.js` gestisce entrambe le viste geografiche.

- `node tests/scenarios.mjs`: 35 controlli di regressione più 27 controlli
  estesi su 252 scenari e su colori, taglia, meteo orario e cambio ora legale.
- `node tests/selector.mjs`: 35 controlli su coerenza di montaggi, profondità,
  vincoli canna, alternative e punteggi.
- `node tests/automatic-recommendations.mjs`: 38 controlli su 147 scenari e
  23.492 combinazioni compatibili: scelta automatica, montaggi distinti,
  peso montato, quota, canna, filtri, identità e apertura delle proposte.
- `node tests/presentations.mjs`: 25 controlli su 700 guide: tre vignette per
  tutti i tipi e target, pause, galleggiabilità, montaggi, taglie, quota e asset.
- `node tests/garda-cases.mjs`: 23 controlli su 252 scenari, derivati dal controllo
  dei resoconti: piombatura e lancio, wacky piombato, creature a drop shot,
  persici profondi in estate, trote invernali, attività osservata e crepuscolo.
- `node tests/temperature.mjs`: 10 controlli su quote e temperatura.
- `python3 tests/geography.py`: sagoma, Sirmione, isole, griglia e GLB condiviso.
- Controllata in browser la selezione specie, il catalogo, i dettagli, il cambio
  cromatico e le viste 2D/3D. I controlli non misurano l'efficacia delle catture.

Il meteo orario usa Open-Meteo su richiesta per la zona scelta, senza necessità
di GPS. Il GPS sceglie la zona del Garda più vicina; a Open-Meteo vengono inviate
le coordinate di quella zona, non il punto GPS esatto. Data e ora sono quelle
dello scenario: il meteo corrente non le sostituisce. Sono mostrati aria,
pioggia, vento, nuvole e pressione; acqua, torbidità e risacca restano separati.
La previsione si può personalizzare e la provenienza passa a “Manuale”.
Alba/tramonto usano le equazioni NOAA e il fuso Europe/Rome.

Regole e fonti: `docs/color-evidence.md`, `docs/presentations.md` e
`docs/garda-field-checks.md`.
Prompt e asset: `assets/illustrations/prompts.json` e `v8-prompts.json`.
Gli asset visitati vengono conservati offline; il nucleo dell'app e il modello
sono precache. Il service worker aggiorna gli asset quando cambia `CACHE_NAME` in `sw.js`.

## Correzioni 9.1

La piombatura automatica cerca il peso più leggero con controllo e margine di
lancio, rispettando il casting della canna; conserva la dimensione della gomma.
Wacky senza piombo o con 1–3 g, creature corte a drop shot e spybait con sei
misure sono inclusi nelle proposte automatiche. La quota del persico sullo
scalino estivo può comprendere 10–15 m; quella della trota invernale considera
la fascia alta anche lontano dalla sponda. Il fondale noto resta un limite.
Il drop shot non è riservato al freddo. Una sola regolazione facoltativa per
l’attività osservata adatta ricerca, tecnica e recupero. Nel limpido vento o
tramonto, da soli, non impongono una livrea bianca o nera.

## Tipi di esca 9.2

Ogni montaggio + forma della gomma è un tipo distinto nel catalogo, nel filtro
e nella classifica: drop shot shad, drop shot worm e drop shot creature non
condividono una sola riga. Ogni tipo sceglie la misura migliore per lo scenario,
con score e guida propri; il confronto misure espande le alternative dello
stesso tipo. La scheda conserva montaggio e forma cambiando dimensione.
La scelta resta automatica. Le combinazioni incompatibili non vengono create.

## Novità 10.x

- **La mia scatola**: le esche che possiedi (tipo, misura, colore), con
  l'opzione di usare solo quelle nei consigli. **Catture**: schede cattura e
  traguardi. Dettagli in `docs/personal-fishing.md`.
- 10.7, motore: la temperatura dell'acqua sposta davvero le quote. Black bass
  sotto 12 °C su scalini 5–10 m; trota con superficie oltre 18 °C sotto il
  termoclino (12–25 m, spesso fuori portata da riva); persico estivo nelle ore
  di sole su sassaie 2–7 m; aspio e cavedano più bassi in acqua fredda. Le
  transizioni sono graduali. Prima la quota cambiava di circa 1 m in tutto l'anno.
  Controlli in `tests/temperature.mjs`.
- 10.7, meteo: l'aria stimata segue una curva giornaliera tra minime e massime
  tipiche del Garda (luglio alle 7: circa 18 °C, non più 30 °C) e all'avvio
  segue stagione e zona, senza sovrascrivere Open-Meteo o valori manuali.
- 10.7, aspetto: nuova palette in `assets/theme.css` (blu lago, turchese dei
  bassi fondali, limone di Limone per la prima scelta, oliva per score alti,
  terracotta per score bassi e avvisi), card più leggibili, testi minimi 11 px.
  Su schermi stretti il pulsante “Vedi i consigli” porta alle esche suggerite.
  Caselle con etichette cliccabili.
- I test girano su GitHub a ogni push (`.github/workflows/tests.yml`), con un
  controllo che ogni file precache in `sw.js` esista.
