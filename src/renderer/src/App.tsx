import { useEffect } from 'react'
import Background from './components/Background'
import TitleBar from './components/TitleBar'
import NavBar from './components/NavBar'
import Home from './screens/Home'
import Settings from './screens/Settings'
import Login from './screens/Login'
import UpdateOverlay from './components/UpdateOverlay'
import FuseBanner from './components/FuseBanner'
import GameLogModal from './components/GameLogModal'
import LiteProposalModal from './components/LiteProposalModal'
import MusicaFondo from './components/MusicaFondo'
import MandoRaiz from './mando/MandoRaiz'
import { useStore } from './store'
import { useHtmlLang, useT } from './i18n'

export default function App(): JSX.Element {
  const tab = useStore((s) => s.tab)
  const ready = useStore((s) => s.ready)
  const account = useStore((s) => s.account)
  const hydrate = useStore((s) => s.hydrate)
  const setUpdateStatus = useStore((s) => s.setUpdateStatus)
  const prewarm = useStore((s) => s.prewarm)
  useHtmlLang()

  useEffect(() => {
    void hydrate()
  }, [hydrate])

  // Pre-calentamiento: en cuanto hay sesión, adelantamos Java + sync en segundo plano
  // para que el botón Jugar arranque casi al instante en el caso común (todo al día).
  useEffect(() => {
    if (account) void prewarm()
  }, [account, prewarm])

  // Suscripción a la auto-actualización (dispara el chequeo en main).
  useEffect(() => {
    if (!window.dbr?.update) return
    const off = window.dbr.update.onStatus(setUpdateStatus)
    void window.dbr.update.check()
    return off
  }, [setUpdateStatus])

  return (
    <div className="relative h-full overflow-hidden text-text">
      <Background />
      <div className="relative z-10 flex h-full flex-col">
        <TitleBar />
        <main className="relative min-h-0 flex-1">
          {!ready ? (
            <Loading />
          ) : !account ? (
            <Login />
          ) : (
            <>
              {tab === 'home' && <Home />}
              {tab === 'settings' && <Settings />}
            </>
          )}
        </main>
        {ready && account && <NavBar />}
      </div>
      <UpdateOverlay />
      <GameLogModal />
      <FuseBanner />
      {ready && account && <LiteProposalModal />}
      {ready && <MusicaFondo />}
      <MandoRaiz />
    </div>
  )
}

function Loading(): JSX.Element {
  const tr = useT()
  return (
    <div className="grid h-full place-items-center">
      <p role="status" className="text-sm text-muted">
        {tr('comun.cargando')}
        <span className="animate-blink">_</span>
      </p>
    </div>
  )
}
