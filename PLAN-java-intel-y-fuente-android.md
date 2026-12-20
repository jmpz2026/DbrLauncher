# Plan: Java en Intel HD antiguas + texto roto en Android

## Problemas reportados

1. **PC, Intel HD 2000 (i3-2100), Windows 10.** El JRE que baja el launcher (Temurin `jdk8u514-b01-jre`)
   cierra el juego con `Pixel format not accelerated`. El jugador lo arregló a mano: copió Java 8u51 dentro de la
   carpeta del JRE. Pidió poder elegir la ruta de Java.
2. **Android.** El jugador abre el menú del juego y toca alguna opción. Después, todos los textos de las pantallas
   de mods salen como fragmentos diagonales. Los quads están en su sitio y el color es correcto, así que lo roto
   es la textura o las UV de la fuente. Solo hay un reporte.

## Diagnóstico

### 1. Java / Intel
- `src/main/java/platform.ts:25`: siempre baja el último Temurin 8 de Adoptium. No hay ruta manual.
- `src/main/launch/index.ts:143`: lanza el `javaw.exe` de ese JRE.
- Causa conocida: desde 8u60, `java.exe` y `javaw.exe` traen en su manifest `supportedOS` el GUID de Windows 10
  (`{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}`). Intel no publicó drivers de Windows 10 para HD 2000/3000. Los drivers
  viejos le niegan el contexto OpenGL acelerado a los procesos que declaran soporte de Windows 10. 8u51 no lo
  declara.
- 8u51 a secas tiene un riesgo: su `cacerts` no trae la raíz ISRG de Let's Encrypt (llegó en 8u141).
- `launch/index.ts:196`: `app.quit()` 2 s después de lanzar. Un crash de OpenGL nunca llega a la UI.
- `src/main/perf/index.ts:52-76`: ya detecta "Intel antigua" con `app.getGPUInfo`. Con la aceleración por hardware
  desactivada, el dato puede venir pobre.

### 2. Fuente en Android (sin confirmar)
- Toda la UI de mods usa `mc.fontRenderer` con el `ascii.png` del pack (`DbrCore/.../ui/Fonts.java`).
- Tres piezas que tocan la textura de la fuente o su dibujo y entran en juego al recargar recursos:
  - `DbrCore/.../texto/ArregloFuenteCliente.java`: vuelve a subir `ascii.png` arreglado en cada recarga, con
    `uploadTextureImageAllocate` sobre el id que acaba de subir vanilla.
  - `DbrOptimizer/.../core/TextureCap.java`: el tope es de 1024 px en Android. `video/TextureCapSetup.java` llama a
    `scheduleResourcesRefresh` si cambia `texture_max`.
  - `DbrOptimizer/.../text/TextBatch.java` (`font_batch`): dibuja con vertex arrays intercalados. GL4ES, MobileGlues
    y Zink pueden tratarlos distinto.
- Opciones que recargan recursos: idioma (`DbrMod/.../MenuPrefs.cambiarIdioma`), `texture_max`, Unicode forzado y
  resourcepacks.

## Decisiones del usuario (2026-12-20)
- Java: **javaw parcheado** (copia sin el GUID de Windows 10) **y ruta de Java manual**. Sin JRE legado 8u51.
- Activación: **automática + interruptor** en Ajustes.
- Crash al arrancar: **esperar y avisar**. No cerrar el launcher hasta que el juego cree la ventana. Si aparece
  `Pixel format not accelerated`, mostrar un aviso que ofrezca el modo de compatibilidad.
- Android: **reproducir en PC primero** con dbr-test. En paralelo, pedir datos al jugador.

## Plan

### Fase A — Launcher (rama `fix/java-intel-antigua`)
1. **Ajustes** (`src/shared/settings.ts` y `src/main/settings/index.ts`):
   - `javaPersonalizado: string | null`: ruta a `java.exe` o `javaw.exe`.
   - `compatIntel: 'auto' | 'on' | 'off'`, por defecto `'auto'`.
   - Validar y migrar los ajustes viejos.
2. **Java manual** (`src/main/java/index.ts`): si hay ruta, se valida con `java -version`. Debe ser 1.8 y debe
   existir. Si falla, el error es claro y no hay vuelta silenciosa al gestionado. IPC para elegir el archivo
   (`dialog.showOpenDialog`) y validarlo.
3. **javaw parcheado** (nuevo `src/main/java/compat.ts`):
   - Copiar `javaw.exe` a `javaw-compat.exe` en la misma carpeta `bin`, para que encuentre `jvm.dll`.
   - Tapar con espacios (mismo largo, sin mover offsets del PE) solo el `supportedOS` de Windows 10 del
     manifest. Sin dependencias: se descartó `resedit`. Se pierde la firma, que el juego no necesita.
   - Rehacer la copia si el JRE cambia (marcador con hash o versión).
   - Si hay ruta manual, no se parchea ese Java.
4. **Detección automática** (reusar `perf`): Windows 10/11 con Intel HD 2000/3000, HD sin número o GMA. Si
   `getGPUInfo` no trae datos, usar `Get-CimInstance Win32_VideoController` por PowerShell, con timeout. Extraer
   la función a un módulo compartido.
5. **Lanzamiento** (`src/main/launch/index.ts`):
   - Elegir el ejecutable: manual, `javaw-compat.exe` o `javaw.exe`.
   - No cerrar a los 2 s. Esperar a que `launcher-game.log` muestre que la ventana se creó (`LWJGL Version` o
     `Created: 1024x512 textures-atlas`, a confirmar), con tope de ~30 s, o a que el proceso salga.
   - Si el log trae `Pixel format not accelerated`, mandar un estado nuevo al renderer.
6. **UI** (`Settings.tsx`, `store.ts`, textos es/en/pt):
   - Sección Java: ruta manual con "Examinar" y "Restablecer", y el selector de compatibilidad Intel.
   - Aviso tras el crash con el botón "Activar compatibilidad y reintentar".
7. **Pruebas**:
   - Unitarias de la edición del manifest: leer `javaw-compat.exe` y comprobar que no trae el GUID de Windows 10 y
     sí los demás.
   - Unitarias de la detección de GPU con textos de ejemplo.
   - Prueba a mano: lanzar con `javaw-compat.exe` en este PC. Debe abrir igual.
   - Build de prueba para el jugador del i3-2100, que es la validación real.
8. Release por tag (ver memoria `release-via-tag-ci`).

### Fase B — Fuente en Android
1. Pedir al jugador: `latest.log` justo después del fallo, el renderer de Zalith (GL4ES, MobileGlues o Zink) y
   la opción exacta que tocó.
2. Reproducir en PC con dbr-test, con `texture_cap` a 1024 como en Android y `font_batch` encendido. Recorrer
   el cambio de idioma, `texture_max`, Unicode forzado y la recarga de resourcepacks (F3+T). Sacar capturas de una
   pantalla de mod.
3. Si se reproduce, aislar la causa apagando una pieza cada vez: `font_batch`, `texture_cap` y
   `ArregloFuenteCliente`. Arreglarla con un test.
4. Si no se reproduce en PC, es específico del renderer de Android. Mitigar solo en Android según el log (por
   ejemplo, `font_batch` con dibujo inmediato) y validar con el jugador.

## Bitácora
- 2026-12-20: investigación de ambos reportes y decisiones del usuario. Plan escrito.
- 2026-12-20: OK del usuario. Al terminar se borra la rama y los cambios van a `main`.
- 2026-12-20: Fase A, pasos 1 a 7, hechos en la rama `fix/java-intel-antigua`. La ruta manual solo entra por el
  IPC `java:elegir` (diálogo nativo y `-version` 1.8), nunca por `settings:set`. `scripts/compat-test.ts` pasa,
  también con el `javaw.exe` real de Temurin 8u492 parcheado arrancando la JVM. `tsc`, `i18n-test` y
  `electron-vite build` pasan. La espera del arranque busca `Forge Mod Loader has identified N mods` en
  `launcher-game.log`, con tope de 90 s.

- 2026-12-20: Fase A commiteada en la rama (`6034e0d`). Falta la prueba a mano del usuario antes del merge.
- 2026-12-20: decisión del usuario para la Fase B: no se le piden datos al jugador de Android. La reproducción
  la hacemos nosotros. Se quita el paso B1 y se empieza por B2 (PC con dbr-test, con `texture_cap` a 1024 y
  `font_batch` encendido). Si en PC no sale, probar en Android propio (APK de `DbrLauncher-android`) con cada
  renderer.
- 2026-12-20: B2 empezado. Pasos nuevos `pasos/DbrMenuPlugin-fuente.yaml` de dbr-test (hub del menú ESC antes y
  después de dos F3+T reales). Comando:
  `DBR_TEST_CLIENTE_JVM='-Ddbro.gpu.fakeVram=200' python dbrtest.py iterar DbrMenuPlugin --pasos '^fu-'`.
  `font_batch` ya viene encendido por defecto.
- 2026-12-20: B2 sin reproducir. Tres pasos en verde y capturas revisadas por un subagente: el texto del hub se ve
  igual antes y después de dos F3+T, con `texture_cap` a 1024 y `font_batch` encendido. Notas:
  - El cliente de prueba copia `texture_max=4` (sin tope) de la config del launcher local. Hay que forzarlo con
    `DBR_TEST_CONFIG_FIJA="dbroptimizer/video.cfg:texture_max=2"`.
  - Cambiar `DBR_TEST_CONFIG_FIJA` no relanzó el cliente reusado, aunque la skill dice que sí. Hizo falta
    `dbrtest.py parar`. Es un posible bug de dbr-test.
  - `texture_max_excepciones` ya excluye `minecraft:textures/font/`, así que el tope no toca `ascii.png`.
  - Faltan en PC: el cambio de idioma desde `MenuPrefs`, la Unicode forzada y el cambio de `texture_max` en
    caliente.
- 2026-12-20: B2 cerrado sin reproducir. dbr-test tiene un paso nuevo, `gui: 'ajuste:<clave>=<valor>'`
  (`Harness.ajuste` del cliente-mod), con tres ajustes: `idioma` llama a `MenuPrefs.cambiarIdioma`, `unicode`
  hace lo del botón vanilla y `texture_max` llama a `VideoConfig.TEXTURE_MAX.setInt`. Los 15 pasos `fu-` pasan:
  2 F3+T, idioma en y es, Unicode forzada, y `texture_max` a 512 y vuelta a 1024. El log trae las 9 recargas.
  Un subagente revisó las 8 capturas: el texto se lee bien en todas y ninguna textura sale rota. Conclusión
  (paso B4): es del renderer de Android (GL4ES, MobileGlues o Zink), no de la lógica de los mods.
- 2026-12-20: Fase A cerrada. Prueba a mano hecha, rama mergeada a `main` y publicada en v1.0.42.
- 2026-12-20: cambio de decisión: sí se le pide la prueba a un jugador de Android, con una guía corta en el
  chat. Prueba 1: apagar "Texto y chat en bloque" (Opciones > Video > Módulos). Prueba 2: cambiar el renderer
  en Zalith. Se piden capturas y el `latest.log`.
- 2026-12-20: investigación por código e internet, sin causa confirmada. Hallazgos: `font_batch` es lo único que
  dibuja texto con vertex arrays de cliente (`TextBatch.drawArrays`). En PC, LWJGL2 rechaza esos arrays si hay un
  VBO enganchado y el código cae al modo inmediato (`TextBatch.java:189`). En Zalith la capa LWJGL3 no hace esa
  comprobación, así que ese respaldo nunca salta. `ArregloFuenteCliente` y `TextureCap` suben la imagen entera
  sin desfase de filas, y nadie deja `GL_UNPACK_*` cambiado. En internet no hay un reporte igual; lo más
  parecido es el `BatchingFontRenderer` de Angelica, que falla con MobileGlues (otro síntoma, crash al iniciar).
  Arreglo: en Android `font_batch` dibuja siempre con `glBegin/glEnd` (`Plataforma.esAndroid()`). Build
  standalone y JUnit en verde. Commit y push a `main` en DbrServerPack y en DbrLauncher.

- 2026-12-20: pack 6.11.0 rehecho desde `82bb09ab` (`c772d5003a2b`). Instalado en TESTEO, en el cliente local
  (`%APPDATA%/dbr-launcher/game/mods`) y en DBR-ASSETS experimental (`3fcb808`, Action del mirror en verde).
  Preparado en `_deploy/2026-12-20-general-update-3` para prod, sin subir. Full y lite no se tocaron.
- 2026-12-20: los 6 solapes de `auditar-mixins.py` ya estaban en el 6.10.0; revisados y anotados (DbrServerPack
  `3e0ff215`). `check` del despliegue repetido sin avisos. Launcher: `v1.0.43` ya publicado, sin tag nuevo.

## Siguiente paso
Subir a prod con el general update 3 (`_deploy/2026-12-20-general-update-3`), con full y lite a la vez. Después,
que el jugador de Android pruebe sin tocar nada. Si sigue roto, usar la guía de dos pruebas (renderer y `latest.log`).
