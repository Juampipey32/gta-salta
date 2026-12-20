# Autos

`autos.glb` tiene los 7 vehículos del tránsito: hatch, sedán, SUV, pickup, taxi, colectivo SAETA y
camión refrigerado de Cosalta. Los hicimos para este juego en Blender con el script
`tools/blender/cargen.py`, sin copiar ningún modelo ni marca real. No hay contenido de terceros.

Para regenerarlos (Blender 4.2 o más nuevo, o `pip install bpy`):

```
python tools/blender/cargen.py -- autos-sin-comprimir.glb
npx gltfpack -i autos-sin-comprimir.glb -o assets/autos/autos.glb -cc -kn -km
```

Cada modelo trae una versión simplificada (`_lod1`) que el juego usa de lejos.

# El 207 del jugador

`207.glb` es un Peugeot 207 Compact generado con [Meshy](https://www.meshy.ai) (Meshy 6 Lite, sin
textura, plan gratuito) a partir de una foto. Después se escaló a metros, se simplificó, se le
sacaron las ruedas y se separó en chapa, vidrios, faros, stops y plásticos con los scripts de
`tools/auto207/`.

- **Modelo:** Model created with [Meshy](https://www.meshy.ai/) –
  [CC BY 4.0 License](https://creativecommons.org/licenses/by/4.0/)
- **Foto de partida:** [Peugeot 207 Compact 1.4 X-Line 2012](https://commons.wikimedia.org/wiki/File:Peugeot_207_Compact_1.4_X-Line_2012_(14624846029).jpg),
  de order_242 (Chile), [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/), recortada.

Para rehacerlo, dentro de `tools/auto207/` (con `numpy`, `scipy`, y `npm i meshoptimizer gltfpack`):

```
python leer.py modelo-de-meshy.glb malla.npz
python prep.py malla.npz
node simp.mjs 48000
python build.py 207.glb 30
npx gltfpack -i 207.glb -o ../../assets/autos/207.glb -cc -kn -km
```
