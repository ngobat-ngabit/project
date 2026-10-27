# Draco decoder

These files are vendored from `three@0.186.1`, `examples/jsm/libs/draco/gltf/`, so the viewer can
decode the `KHR_draco_mesh_compression` geometry in `public/models/ingenuity.glb` without a CDN or
an additional npm dependency.

- `draco_decoder.wasm`
- `draco_wasm_wrapper.js`
- `draco_decoder.js` (JavaScript fallback for browsers without WebAssembly)

The Draco decoder is loaded only when a model declares Draco compression.

- Project: <https://github.com/google/draco>
- License: Apache License 2.0
