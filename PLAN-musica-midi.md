# Plan: música del launcher compuesta en MIDI

## Objetivo
Quitar los créditos de Stable Audio y cambiar `src/renderer/src/assets/musica.ogg` (bucle de 40 s generado con
Stable Audio, entrada `launcher_menu` de `DbrServerPack/tools/musica_prompts.json`) por una pista compuesta en
código con `DbrServerPack/tools/musica_midi/`, como el resto del pack.

## Decisiones del usuario (2026-12-20)
- OK al plan.
- Se mantiene el carácter de la pista actual: aventura anime tranquila y esperanzadora, cuerdas, flauta con la
  melodía, arpa y piano, taiko suave, 88 BPM, re mayor, bucle.

## Plan
1. Componer `DbrServerPack/tools/musica_midi/pistas/launcher_menu.py`, con los bucles `planeta_*` como molde.
   Bucle de 50 a 60 s.
2. Renderizar con `render.py launcher_menu`. Comprobar con earshot: −15 LUFS, pico de −1 dBTP o menos, costura
   del bucle y realismo frente a la pista vieja.
3. El usuario escucha el `.ogg`. No se integra nada sin su OK.
4. Launcher:
   - reemplazar `musica.ogg`;
   - cambiar la tarjeta de créditos de `Settings.tsx` a "Música original" y nombrar los bancos libres (VSCO 2 CE,
     Osiris Piano, Karoryfer; CC0);
   - cambiar `ajustes.credito_musica` en `i18n.ts` (es, en, pt) y el comentario de `MusicaFondo.tsx`.
5. DbrServerPack: `"motor": "midi"` en `launcher_menu` de `musica_prompts.json`, y la pista en la lista de
   música compuesta en código de `COPYRIGHT.md`.
6. Commit en los dos repos. Release del launcher por tag.

## Bitácora
- 2026-12-20: plan escrito y aprobado.
- 2026-12-20: pasos 1 y 2 hechos. `launcher_menu.py` compuesto y renderizado: 54,5 s, −15,0 LUFS, pico real
  −2,6 dBTP. earshot da `realness` 0,92 (la pista vieja de Stable Audio daba 0,56). La primera versión saltaba
  4,5 LU en la costura del bucle. Los compases 19 y 20 bajan (sin bombo ni flauta arriba) y la intro lleva
  chelos, así que el salto quedó en 1,8 LU.

- 2026-12-20: OK del usuario a la pista. Pasos 4 a 6 hechos:
  - `musica.ogg` reemplazada;
  - la tarjeta de créditos de Ajustes nombra VSCO 2 CE, Osiris Piano y Karoryfer;
  - `ajustes.credito_musica` cambiado en es, en y pt;
  - `typecheck`, `i18n-test` y `build` pasan;
  - DbrServerPack `a9e366ea`: `"motor": "midi"` y la pista en `COPYRIGHT.md`;
  - release v1.0.43 del launcher por tag.

- 2026-12-20: CI `Build & Release` de v1.0.43 en verde. Assets publicados: setup.exe, blockmap, AppImage, .deb,
  latest.yml y latest-linux.yml.

## Siguiente paso
Plan cerrado. No queda nada pendiente.
