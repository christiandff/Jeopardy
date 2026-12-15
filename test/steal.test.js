// Bryteren «stjeling»: av betyr at feil svar viser fasiten
const test = require('node:test');
const assert = require('node:assert');
const { startServer, mkAdmin, mkPlayer } = require('./helpers');

test('uten stjeling går feil svar rett til fasiten', async t => {
  const srv = await startServer({ env: { AUTO_OPEN_MS: '0' } });
  t.after(() => srv.cleanup());
  const admin = await mkAdmin(srv), a = await mkPlayer(srv, 'A');
  await mkPlayer(srv, 'B');
  admin.act('setTimers', { buzzSecs: 0, answerSecs: 0, steal: false });
  await admin.waitState(s => s.settings.steal === false);
  admin.act('start');
  admin.act('select', { c: 0, r: 0 });
  admin.act('open');
  await a.waitState(s => s.current?.phase === 'open');
  a.buzz();
  await admin.waitState(s => s.current.answering === a.id);
  admin.act('wrong');
  await admin.waitState(s => s.current.phase === 'revealed');
  assert.deepEqual(srv.errors(), []);
});
