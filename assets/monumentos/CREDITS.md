# Monumentos

`monumentos.glb` tiene el Cabildo y la Catedral Basílica de Salta, frente a la Plaza 9 de Julio.
Los modelamos para este juego en Blender con `tools/blender/monumentos.py`, a partir de su
disposición conocida (galería de 15 arcos en dos pisos y torre central en el Cabildo; fachada con
tres portales, dos campanarios y cúpula en la Catedral). No hay contenido de terceros.

Para regenerarlos:

```
python tools/blender/monumentos.py -- monumentos-sin-comprimir.glb
npx gltfpack -i monumentos-sin-comprimir.glb -o assets/monumentos/monumentos.glb -cc -kn -km -kv
```
