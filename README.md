# Concours

A 3D car showroom: a dust sheet is pulled off a Ferrari LaFerrari, Lamborghini Veneno or McLaren P1, then you can drag to look around. Plain HTML, CSS and JavaScript with Three.js loaded from a CDN. There is no build step.

## Deploy on GitHub Pages
1. Create a new repository and upload everything in this folder, keeping the `models/` folder. Include the hidden files `.nojekyll` and `.gitattributes`.
2. Go to **Settings > Pages**, set the source to **Deploy from a branch**, pick `main` and `/ (root)`, and save.
3. After a minute the site is live at `https://<your-username>.github.io/<repo-name>/`.

Uploading in the browser works because every file is under GitHub's 25 MB upload limit. The Ferrari model is stored as two parts (`laferrari.glb.001` and `.002`) and the page joins them when it loads.

## Run locally
Browsers block models and ES modules opened straight from disk, so use a server:

    python3 -m http.server 8000

then open http://localhost:8000.

## Notes
- The models came from vecarz.com. Check their licence before making the repository public.
- If a car faces backwards, set `rotY: Math.PI` for it at the top of `script.js`.
- Three.js is pinned to 0.170.0 in the import map in `index.html`.
