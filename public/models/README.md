# Ingenuity 3D model

`ingenuity.glb` is the NASA 3D Resources model of the Ingenuity Mars Helicopter.

- Source page: <https://science.nasa.gov/3d-resources/ingenuity-mars-helicopter/>
- Direct download: <https://assets.science.nasa.gov/content/dam/science/cds/3d/resources/model/ingenuity-mars-helicopter/Ingenuity%20Mars%20Helicopter.glb>
- Credit: NASA/Brian E. Kumanchik
- GitHub mirror: <https://github.com/nasa/NASA-3D-Resources/tree/master/3D%20Models/Ingenuity%20Mars%20Helicopter>
- Usage guidelines: <https://www.nasa.gov/nasa-brand-center/images-and-media/>

The downloaded file was originally named `Ingenuity Mars Helicopter.glb` and was renamed to
`ingenuity.glb` so the application can load it from a stable path. The model contents were not modified.

Technical notes:

- glTF 2.0 binary (GLB), approximately 2.0 MB.
- Requires `KHR_draco_mesh_compression`, so the Draco decoder is served from `public/draco/`.
- Uses `EXT_texture_webp` textures, supported by current browsers.
- Y-up; the viewer computes the bounding box and centers the model at runtime.
