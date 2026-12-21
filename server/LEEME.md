# Servidor multijugador

Reparte posiciones, nombres, chat y bocinas entre los jugadores de una misma sala. Cada jugador
simula su propio auto; el servidor revisa lo que llega y lo reenvía. No guarda nada en disco.
El tránsito, los peatones, la hora y las misiones son de cada uno: no se comparten.

## Probar en la compu
```
npm install
npm start          # ws://localhost:8211
npm test
node bots.mjs 3 prueba -716 109    # jugadores falsos en la sala "prueba"
```
Abierto desde `localhost`, el juego usa ese servidor solo.

## Instalar en un VPS
La página va por https, así que el navegador exige `wss://`: hace falta un nombre con certificado.
Sin dominio propio sirve `1-2-3-4.sslip.io`, con la IP del VPS separada por guiones.

**Así está en el VPS de Juampi:** archivos en `~/gta-salta`, servicio de usuario `gta-salta.service`
(`systemctl --user status gta-salta`) en `127.0.0.1:8211`, y `setup-nginx.sh` (una vez, como root)
lo publica por https sin tocar los otros sitios.

**Con Docker y los puertos 80 y 443 libres:**
```
DOMINIO=juego.midominio.com docker compose up -d --build
```

**Si ya hay un nginx u otro proxy:** levantar el servidor en un puerto interno
(`DIRECCION=127.0.0.1 PROXY=1 LOCAL=0 npm start`) y en el nginx del dominio:
```
location / {
  proxy_pass http://127.0.0.1:8211;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_read_timeout 120s;
}
```

Para comprobarlo: `https://juego.midominio.com/salud` tiene que responder `"ok":true`.
Después se pone la dirección en el `<meta name="servidor-multijugador">` de `index.html`
(`wss://juego.midominio.com`). Vacío, la opción "Con otros" no aparece.

## Variables
| Nombre | Para qué | Por defecto |
|---|---|---|
| `PUERTO` / `DIRECCION` | dónde escucha | `8211` / `0.0.0.0` |
| `ORIGENES` | páginas que pueden conectarse, separadas por coma | la de GitHub Pages |
| `LOCAL` | `0` para no aceptar páginas abiertas en localhost | `1` |
| `PROXY` | `1` solo detrás de un proxy, para leer la IP real | `0` |

Límites: 24 jugadores por sala, 200 en total, 16 conexiones por IP.
