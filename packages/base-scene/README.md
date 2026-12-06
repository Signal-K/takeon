# TakeOn modular Earth base kit

The base is assembled from independently authored, transparent prop assets over
a procedurally drawn terrain scene. The source PNGs in `assets/` are the first
reusable kit: workshop bay, control cabin, storage module, launch gantry, and
launch rocket. `BASE_SCENE_ASSET_MANIFEST` maps scene roles to package-relative
asset paths. Integrations may load these as image objects and pass them to
`drawBaseScene(..., { assets })`.

Every prop is a separate object so layouts can move, scale, or hide components
without baking the base into a single image. The scene renderer continues to
generate its sky, ridgelines, and terrain procedurally. The palette follows the
Landnam concept: cool blue-gray and off-white structures, green terrain, and
small safety accents.
