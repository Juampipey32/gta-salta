# Monumentos

## Catedral Basílica y Cabildo

`catedral.glb` y `cabildo.glb` los modelamos con código, sin contenido de terceros: `tools/monumentos/plaza.py`
(necesita numpy y usa las piezas de `san_francisco.py`) arma los edificios; `js/plaza9.js` los ubica y agrega
el piso, los choques y las luces. Las proporciones salen de mirar fotos de los edificios reales, frente a la
Plaza 9 de Julio, y su planta es la de OpenStreetMap.

```
python tools/monumentos/plaza.py catedral catedral-sin-comprimir.glb
python tools/monumentos/plaza.py cabildo cabildo-sin-comprimir.glb
npx gltfpack -i catedral-sin-comprimir.glb -o assets/monumentos/catedral.glb -cc -kn -km -kv -vp 15
npx gltfpack -i cabildo-sin-comprimir.glb -o assets/monumentos/cabildo.glb -cc -kn -km -kv -vp 15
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

## Plaza 9 de Julio

`plaza9-bronces.glb` y `plaza9-piezas.glb`: monumento a Arenales, fuente, glorieta, faroles, bancos, rejas y palmeras.
Hechos con código propio (`tools/monumentos/plaza9julio.py`), mirando fotos de la plaza solo como referencia.
Los caminos, la fuente, el monumento y la glorieta están donde los ubica OpenStreetMap (© colaboradores de OpenStreetMap, ODbL).

## Planta de Cosalta

Se dibuja con código propio en `js/cosalta.js`, sin archivos de terceros. El terreno y el camino interno son los de
OpenStreetMap (© colaboradores de OpenStreetMap, ODbL); las formas salen de mirar fotos de la calle solo como referencia.
El cartel es un dibujo propio inspirado en la marca, que pertenece a la Cooperativa Salteña de Tamberos.
