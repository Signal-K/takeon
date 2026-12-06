# TakeOn modular Earth base kit

The scene is assembled from separate transparent props over procedural sky,
ridgelines, tree line, and terrain. The current kit has a workshop bay, control
cabin, storage modules, empty launch gantry, rocket, and communications dish.
The gantry and rocket are independently positioned so the rocket can appear
only when it is staged on the pad.

`BASE_SCENE_ASSET_MANIFEST` maps scene roles to the PNGs in `assets/`. Load them
as image objects and pass them to `drawBaseScene(..., { assets })`. The scene
layout can reposition, scale, or hide each facility without baking the base
into one background image. The palette uses cool blue-gray metal, off-white
concrete, muted green terrain, and sparse orange safety marks.
