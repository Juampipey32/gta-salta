# Personaje

`hombre.glb` sale del ejemplo `clothed-casual` de
[Dramatis](https://github.com/tonioloewald/dramatis3d) (código Apache-2.0). Según los datos de
licencia que trae el propio archivo, todo el contenido es CC0-1.0 salvo el tono de piel:

| Parte | Origen | Licencia |
| --- | --- | --- |
| Cuerpo, ojos, pestañas, cejas, pelo, ropa y zapatos | [MakeHuman](http://www.makehuman.org) (cuerpo hm08, pelo short02, cejas eyebrow001, ropa male_casualsuit02, zapatos shoes01) | CC0-1.0 |
| Esqueleto con nombres UAL | Universal Animation Library de [Quaternius](https://quaternius.com) | CC0-1.0 |
| Tono de piel | Monk Skin Tone Scale, Dr. Ellis Monk y Google, https://skintone.google | CC-BY-4.0 |

**Atribución requerida (CC-BY-4.0):** el color de piel del personaje usa la Monk Skin Tone Scale
de Dr. Ellis Monk y Google (https://skintone.google), con licencia
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Cambios propios: se sacaron dientes, lengua y gestos faciales, y se repintaron la ropa, las
zapatillas y el pelo para que el protagonista se parezca a la referencia (camisa azul marino
abierta, remera gris, jean oscuro, zapatillas marrones de suela blanca, pelo corto canoso).

En el juego (`js/character.js`) se le cambia la ropa: remera roja con escudo y cuello blanco, short
azul y zapatillas rojas. Los brazos y las piernas descubiertos se modelan ahí mismo.

`caminar.glb` es la animación `Walk_Loop` de la Universal Animation Library de Quaternius
(CC0-1.0). El trote y la pose quieta se arman en el juego a partir de esa misma caminata.

# Peatones

Los tres cuerpos de los peatones salen de ejemplos de
[Dramatis](https://github.com/tonioloewald/dramatis3d) (código Apache-2.0). Igual que con el
protagonista, todo es CC0-1.0 de [MakeHuman](http://www.makehuman.org) y Quaternius salvo el tono
de piel, que es la Monk Skin Tone Scale (CC-BY-4.0, con la atribución de arriba).

| Archivo | Ejemplo de Dramatis | Partes MakeHuman (CC0-1.0) |
| --- | --- | --- |
| `peaton.glb` | `clothed-casual` (ropa original, sin repintar) | cuerpo hm08, pelo short02, ropa male_casualsuit02, zapatos shoes01 |
| `mujer.glb` | `samples/out/long-hair` | ropa female_sportsuit01, pelo long01, zapatos shoes02 |
| `vecino.glb` | `samples/out/extreme-heavy` | ropa male_worksuit01, pelo afro01, zapatos shoes03 |

Cambios propios: se sacaron dientes, lengua, pestañas y gestos faciales, las texturas se
pasaron a 512 px WebP y la malla se comprimió con meshopt. En el juego se cambia el color de la
ropa, la piel y el pelo de cada peatón. Caminan con la misma `caminar.glb`.
