// Test del modo de compatibilidad Intel (main/java/compat.ts y gpu.ts). No necesita Electron:
//   npx esbuild scripts/compat-test.ts --bundle --platform=node --external:electron --outfile=out/compat-test.js && node out/compat-test.js [ruta\javaw.exe]
// Con la ruta de un javaw.exe real, además parchea una copia en una carpeta temporal y la ejecuta.
import { spawnSync } from 'child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { COMPAT_EXE, WIN10_GUID, asegurarJavawCompat, declaraWin10, quitarWin10 } from '../src/main/java/compat'
import { esWin10OMas, nombreSinWin10 } from '../src/main/java/gpu'

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error('ASSERT FAIL: ' + msg)
  console.log('  ok -', msg)
}

const manifest = (win10: string): Buffer =>
  Buffer.from(
    'MZ\0\0binario<compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application>' +
      '<supportedOS Id="{35138b9a-5d96-4fbd-8e2d-a2440225f93a}"></supportedOS>' +
      win10 +
      '</application></compatibility>\0\0fin',
    'latin1'
  )

console.log('1) quitarWin10')
for (const forma of [
  `<supportedOS Id="{${WIN10_GUID}}"></supportedOS>`,
  `<supportedOS Id="{${WIN10_GUID}}"/>`,
  `<supportedOS Id="{${WIN10_GUID.toUpperCase()}}" />`
]) {
  const exe = manifest(forma)
  const out = quitarWin10(exe)
  assert(out !== null && out.length === exe.length, `mismo largo: ${forma}`)
  assert(!declaraWin10(out!), 'sin el GUID de Windows 10')
  assert(out!.toString('latin1').includes('35138b9a'), 'el resto del manifest sigue igual')
  assert(declaraWin10(exe), 'el original no se toca')
}
assert(quitarWin10(manifest('')) === null, 'sin GUID: null (Java viejo, nada que hacer)')
const doble = manifest(`<supportedOS Id="{${WIN10_GUID}}"/><supportedOS Id="{${WIN10_GUID}}"/>`)
assert(quitarWin10(doble) === null, 'GUID dos veces: no se toca')

console.log('2) nombre de GPU')
for (const n of ['Intel(R) HD Graphics 2000', 'Intel(R) HD Graphics 3000', 'Intel(R) HD Graphics', 'Mobile Intel(R) 4 Series Express Chipset Family GMA 4500', 'Intel(R) HD Graphics Family']) {
  assert(nombreSinWin10(n), `sin driver Win10: ${n}`)
}
for (const n of ['Intel(R) HD Graphics 4000', 'Intel(R) HD Graphics 2500', 'Intel(R) UHD Graphics 620', 'Intel(R) HD Graphics 530', 'Intel(R) Iris(R) Xe Graphics', 'NVIDIA GeForce GTX 750', 'AMD Radeon HD 6450']) {
  assert(!nombreSinWin10(n), `con driver Win10: ${n}`)
}
assert(esWin10OMas('10.0.19045') === (process.platform === 'win32'), 'Windows 10 por os.release')
assert(!esWin10OMas('6.3.9600'), 'Windows 8.1 no')

const real = process.argv[2]
if (real) {
  console.log('3) javaw.exe real:', real)
  // Copia de la carpeta bin no hace falta: el exe parcheado se prueba junto al original.
  const tmp = mkdtempSync(join(tmpdir(), 'compat-'))
  try {
    const javaw = join(tmp, 'javaw.exe')
    copyFileSync(real, javaw)
    assert(declaraWin10(readFileSync(javaw)), 'el javaw real declara Windows 10')
    const compat = asegurarJavawCompat(javaw)
    assert(compat === join(tmp, COMPAT_EXE), 'crea javaw-compat.exe al lado')
    assert(!declaraWin10(readFileSync(compat!)), 'la copia no declara Windows 10')
    assert(asegurarJavawCompat(javaw) === compat, 'segunda vez: reutiliza la copia')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  // Ejecutarlo en su carpeta bin real (necesita jvm.dll): se copia allí y se borra al final.
  const enBin = join(dirname(real), 'javaw-compat-test.exe')
  const parche = quitarWin10(readFileSync(real))!
  require('fs').writeFileSync(enBin, parche)
  try {
    const r = spawnSync(enBin, ['-XshowSettings:properties', '-version'], { encoding: 'utf-8', timeout: 30000 })
    assert(r.status === 0, `javaw parcheado arranca la JVM (status ${r.status})`)
  } finally {
    rmSync(enBin, { force: true })
  }
}
console.log('compat-test OK')
