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
