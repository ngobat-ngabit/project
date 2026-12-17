# Ingenuity Inspector

An interactive 3D exhibit of NASA's Ingenuity Mars Helicopter, built with React, TypeScript, Vite,
and Three.js.

Phase 1 provides the foundational viewer: model loading, PBR environment lighting, orbit and zoom
controls, camera reset, on-demand rendering, and clear loading/error states.

## Getting started

```bash
npm install
npm run dev
```

Open the printed local URL. The app loads `public/models/ingenuity.glb`.

## Scripts

```bash
npm run dev      # Vite development server
npm run lint     # ESLint
npm run build    # TypeScript build + production bundle
npm run preview  # Preview the production build
npx tsc --noEmit # Type check
```

## Project structure

- `src/components/IngenuityViewer.tsx` — reusable viewer, loading/error overlays, reset button.
- `src/hooks/useThreeViewer.ts` — Three.js lifecycle, controls, render-on-demand, camera API.
- `src/three/loadIngenuityModel.ts` — validated GLB fetch, optional Draco/Meshopt decoders, centering.
- `src/three/cameraFit.ts` — bounding-sphere camera fit.
- `src/three/cameraFocus.ts` — cancellable selection-driven camera direction/distance.
- `src/three/dispose.ts` — GPU resource disposal.
- `src/types/viewer.ts` — viewer and camera types.
- `public/models/ingenuity.glb` — NASA 3D Resources model (see `public/models/README.md`).
- `public/draco/` — vendored Draco decoder (see `public/draco/README.md`).

## Camera API

`useThreeViewer` returns `resetCamera()`, `zoomBy(factor)`, `focusCamera(worldPosition)`, and
`subscribeCameraChange(listener)`, plus the current phase, error state, and `retry()`. Manual camera
input cancels a focus transition; `prefers-reduced-motion` disables it.

## Model credit

NASA 3D Resources — Ingenuity Mars Helicopter, credit NASA/Brian E. Kumanchik. See
`public/models/README.md` for the source URL and usage guidelines.
