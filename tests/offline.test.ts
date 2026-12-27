import { expect, test } from 'bun:test'
import { makePirataAccount } from '../src/main/auth/offline'

test('mismo UUID que da Minecraft a una cuenta sin premium', () => {
  // UUID.nameUUIDFromBytes("OfflinePlayer:Notch")
  expect(makePirataAccount(' Notch ')).toEqual({
    type: 'pirata',
    username: 'Notch',
    uuid: 'b50ad385-829d-3141-a216-7e7d7539ba7f'
  })
})

test.each(['', 'ab', 'x'.repeat(17), 'con espacio', 'ñandu', '../../etc', 'a;b;c'])('nombre no válido: %p', (n) => {
  expect(() => makePirataAccount(n)).toThrow()
})
