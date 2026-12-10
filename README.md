# ARTIFACT — starter website

This is a beginner-friendly static website starter. It uses HTML, CSS and JavaScript. No paid service, database, API key or Python server is required.

## 1. Open in Visual Studio Code
1. Extract the ZIP file.
2. In VS Code choose **File → Open Folder** and select the `artifact_starter` folder.
3. Install the **Live Server** extension (Ritwick Dey) from the Extensions panel.
4. Open `index.html`, right-click and choose **Open with Live Server**.

Do not double-click `index.html` to test it: the artwork JSON is loaded with `fetch`, which works correctly through a local web server.

## 2. Add artwork images later
Put each image in `assets/images/` using the exact filename in `data/artworks.json`.
Example: `assets/images/starry-night.jpg`.
The first prototype deliberately uses designed colour placeholders so you can build and test the website before collecting image files.

Check each image's licence and permitted reuse before publishing it. Museum collection pages often state the rights status. Keep a source/rights record for every image.

## 3. Add your own audio recordings
Create a folder under `assets/audio/` for each artwork ID. Example:
`assets/audio/starry-night/`
Put MP3 files in it with these names:
- `traditional.mp3`
- `observation.mp3`
- `context.mp3`
- `technique.mp3`
- `interpretation.mp3`

The matching buttons are already connected. Audio never starts automatically. The visitor must activate a listen button.

## 4. Important next improvement
The transcript panel is a placeholder. Before user testing, add the exact written transcript for each recording and make it appear when its audio layer is selected. Also add a reliable image rights/source field for every artwork.

## 5. Publish free
A simple option is GitHub Pages:
1. Create a GitHub account if you do not have one.
2. Create a **public** repository, e.g. `artifact-accessible-art`.
3. Upload the contents of this folder (index.html, style.css, script.js, data, assets).
4. Open repository **Settings → Pages**.
5. Under Build and deployment choose **Deploy from a branch**, select `main` and `/ (root)`, then Save.
6. Wait for the published URL shown in Pages settings.

The URL will look like `https://YOUR-USERNAME.github.io/artifact-accessible-art/`. A custom domain is optional and normally costs money to register. Keep the repository public only if you are comfortable making your source code public.

## 6. Current limitations
- The 15 artwork entries are starter content, not finished research descriptions.
- Image files and audio files are not included.
- Audio transcript text has not yet been added.
- Verify facts, image rights, and source references before presenting the project as complete.
