# Edificios de Google Open Buildings

Genera `data/edificios_google.bin` (contorno y altura de los edificios de Salta).

1. Contornos, solo la zona del juego (lee 93 MB al vuelo y guarda 43 MB):

       curl -sSf https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_6_gzip_no_header/941b_buildings.csv.gz | gunzip | awk -F, '$1>-24.828 && $1<-24.752 && $2>-65.442 && $2<-65.374' > salta.csv

2. Alturas 2023 (lee unos 154 MB y deja `h.npz`): `python alturas.py`
3. Archivo del juego: `python build.py salta.csv h.npz ../../data/salta_world.json ../../data/edificios_google.bin`

Necesita numpy y Pillow. No subir `salta.csv` ni `h.npz`.
