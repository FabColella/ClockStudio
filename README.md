# Clock Studio

Interactive 3D-printable wall clock designer running 100% in the browser with **Three.js**, **TypeScript**, and **`manifold-3d` WebAssembly** (non-blocking Web Worker).

## Local Development & Testing

1. Install dependencies (one-time):
   ```bat
   utilities\install_deps.bat
   ```
2. Start the live dev server with instant Hot Reload:
   ```bat
   utilities\start_dev.bat
   ```
   Or via terminal: `npm run dev` → open `http://localhost:5173`.
3. Run unit tests:
   ```powershell
   npm test
   ```

## GitHub Pages Auto-Deployment

1. Push this repository to GitHub (`main` branch).
2. In your GitHub repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every `git push` to `main` automatically runs `npm test`, builds `dist/`, and publishes to `https://<username>.github.io/<repo>/`.