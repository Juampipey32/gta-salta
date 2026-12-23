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

## Monumento a Güemes

`guemes-bronce.glb`, `guemes-gauchos.glb` y `guemes-piedra.glb` los esculpimos con código, sin
contenido de terceros: `tools/monumentos/guemes.py` (necesita numpy y scipy) arma las figuras y la
piedra; `js/guemes.js` agrega las placas, la fuente y la explanada. Las proporciones salen de mirar
fotos del monumento real, obra de Víctor Garino. La inscripción larga es solo decorativa.
Su ubicación es la de OpenStreetMap, sobre Avenida Uruguay.

```
python tools/monumentos/guemes.py .
npx gltfpack -i bronce.glb -o assets/monumentos/guemes-bronce.glb -cc -kn -km -kv -si 0.09
npx gltfpack -i gauchos.glb -o assets/monumentos/guemes-gauchos.glb -cc -kn -km -kv -si 0.035
npx gltfpack -i piedra.glb -o assets/monumentos/guemes-piedra.glb -cc -kn -km -kv
```

## Iglesia San Francisco

`san-francisco.glb` la modelamos con código, sin contenido de terceros: `tools/monumentos/san_francisco.py`
(necesita numpy) arma la fachada, el campanario, la nave y la estatua del atrio; `js/sanFrancisco.js`
agrega los letreros, el piso y las luces. Las proporciones salen de mirar fotos de la iglesia real.
Su ubicación es la de OpenStreetMap, en Caseros y Córdoba.

```
python tools/monumentos/san_francisco.py san-francisco-sin-comprimir.glb
npx gltfpack -i san-francisco-sin-comprimir.glb -o assets/monumentos/san-francisco.glb -cc -kn -km -kv -vp 15
```
