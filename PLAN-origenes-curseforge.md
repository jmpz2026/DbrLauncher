# Plan: 404 de los mods de CurseForge

**Síntoma (2026-12-25):** eze_o_furuya no puede jugar: `Descarga falló (404)` para `4d5d2ae7…` (`DragonBlockC-v1.4.85.jar`).

**Causa:** `edge.forgecdn.net` da 404 para los 5 jars de JinGames. Desde DBR-77 no se suben a la rama `assets`, así que ni R2 ni el release los tienen. Solo afecta a quien tenga que bajarlos.

## Decisiones

- Usar `mediafilez.forgecdn.net` (mismos jars, SHA-1 y tamaño comprobados). Sin versión nueva del launcher.
- Comprobar los orígenes cada día. El workflow va en `main` porque los `schedule` solo corren en la rama por defecto.
- El usuario aprobó el plan completo, con push a `assets` y a `main`.

## Pasos

1. Cambiar el host en `origenes-oficiales.json` y aplicar a los 3 manifests.
2. Push a `assets` y comprobar los manifests publicados.
3. Workflow `verificar-origenes-diario.yml` en `main` y ejecutarlo una vez a mano.

## Bitácora

- 2026-12-25: diagnóstico y plan aprobado. Paso 1 hecho: 7/7 URL con el SHA-1 esperado y `check-manifests.mjs` OK.
