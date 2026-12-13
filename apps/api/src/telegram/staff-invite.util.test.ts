import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { transferInviteIdentity } from './staff-invite.util';

describe('transferInviteIdentity', () => {
  it('moves phone and name from the invite placeholder to the real account', () => {
    const stub = { name: 'Admin Two', phone: '+998901112233', telegramId: null, passwordHash: null };
    const real = { name: 'tg_user', phone: null, telegramId: '777' };
    assert.equal(transferInviteIdentity(stub, real), true);
    assert.equal(real.phone, '+998901112233');
    assert.equal(real.name, 'Admin Two');
    assert.equal(stub.phone, null);
  });

  it('keeps an existing phone on the real account', () => {
    const stub = { name: 'Cook', phone: '+998900000001', telegramId: null, passwordHash: null };
    const real = { name: 'x', phone: '+998909999999', telegramId: '1' };
    transferInviteIdentity(stub, real);
    assert.equal(real.phone, '+998909999999');
  });

  it('does nothing for an account that already has Telegram or a password', () => {
    const stub = { name: 'A', phone: '+998901', telegramId: '5', passwordHash: null };
    const real = { name: 'B', phone: null, telegramId: '6' };
    assert.equal(transferInviteIdentity(stub, real), false);
    assert.equal(real.phone, null);
    assert.equal(stub.phone, '+998901');
  });
});
