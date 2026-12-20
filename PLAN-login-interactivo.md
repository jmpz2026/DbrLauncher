# PLAN — Login premium interactivo como respaldo

## Problema
Un jugador en Windows completa el login de Microsoft ("All done! You're now signed in to Minecraft
Launcher") pero el launcher muestra:
"Error de Microsoft: The user could not be authenticated or user interaction is required...".
`login.live.com` rechaza el canje del device code (`invalid_grant` / `interaction_required`) porque
la cuenta necesita un paso interactivo (2FA, verificación, permiso parental...) que el device code
flow no puede mostrar. El flujo funciona para el resto de cuentas.

## Decisión del usuario
Respaldo interactivo: si el device code falla con ese error, abrir una ventana de Electron con el
login de Microsoft (authorization code flow, mismo client ID `00000000402b5328`, redirect
`https://login.live.com/oauth20_desktop.srf`) y canjear el `code`.

## Pasos
1. `src/main/auth/microsoft.ts`: `invalid_grant`/`interaction_required` en el polling → `AuthError`
   de tipo `interaction`; log del código exacto; `loginInteractivo()` con `BrowserWindow`.
2. `src/main/auth/index.ts`: ante `interaction`, abrir la ventana; el resto de la cadena igual.
3. `src/shared/i18n.ts`: textos es/en/pt (ventana cerrada, error del login en ventana).
4. Typecheck + probar la ventana con una cuenta normal. El jugador confirma con la siguiente versión.

## Bitácora
- 2026-12-17: diagnóstico y plan aprobado.
- 2026-12-17: pasos 1-3 hechos en rama `fix/login-interactivo` (ventana en `auth/index.ts` → `loginVentana`, canje en `microsoft.ts` → `exchangeCode`, clave `err.ms_ventana_cerrada`). Typecheck OK. URL de authorize responde 200 con la página de login.
- 2026-12-17: commit f6a2609, merge a main, release v1.0.40 publicado por CI (exe, AppImage, deb, latest.yml). Ventana sin probar con login real.
- 2026-12-17: reporte tras v1.0.40: el jugador hace el device code, falla, se abre la ventana y Microsoft bloquea ese segundo login por ser seguido. Decisión del usuario: ventana primero en PC; device code solo si la página de login no carga (`VentanaNoCargo`, `did-fail-load`). Nunca dos logins encadenados. Typecheck OK. Commit 0cfc120, release v1.0.41 publicado por CI.
- 2026-12-20: el usuario confirma que el login ya funciona con v1.0.41. Plan cerrado.

## Siguiente paso
Plan cerrado. No queda nada pendiente.
