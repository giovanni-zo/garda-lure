# Pubblicare Garda Lure

L'app è statica: basta un hosting HTTPS (GitHub Pages, Netlify, Vercel).
Il file `.nojekyll` evita trasformazioni Jekyll su GitHub Pages.

## GitHub Pages

1. Nel repository: Settings → Pages.
2. Source: Deploy from a branch · Branch: `main` · Folder: `/ (root)`.
3. Dopo 1–3 minuti l'app è online su `https://<utente>.github.io/garda-lure/`.

Ogni push su `main` pubblica la nuova versione.

## Aggiornamenti e cache offline

`sw.js` usa network-first per la pagina e cache-first (con aggiornamento in
background) per gli altri file. Quando modifichi un file in `assets/`:

1. aggiorna il suo `?v=` in `index.html` e nella lista `APP_SHELL` di `sw.js`;
2. aggiungi a `APP_SHELL` ogni nuovo file necessario offline;
3. cambia `CACHE_NAME` in `sw.js`, così le vecchie cache vengono eliminate.

## Prima di pubblicare

```
for t in tests/*.mjs; do node "$t" || exit 1; done
python3 tests/geography.py
```

## Installazione sul telefono

- Android/Chrome: menu → Installa app / Aggiungi a schermata Home.
- iPhone/Safari: Condividi → Aggiungi alla schermata Home.
