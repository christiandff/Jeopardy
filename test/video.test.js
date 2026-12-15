// Egne videoer i spørsmål/svar, og valget om bildet skal avsløres gradvis
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, login, mkAdmin, mkPlayer, mkDisplay, sleep } = require('./helpers');

test('video: opplasting, lagring, avspilling og skjult svarvideo', async t => {
  const srv = await startServer({ env: { AUTO_OPEN_MS: '50' } });
  t.after(() => srv.cleanup());
  const cookie = await login(srv);
  const upload = (type, body, headers = { Cookie: cookie }) =>
    fetch(srv.base + '/api/upload-video', { method: 'POST', headers: { 'Content-Type': type, ...headers }, body });

  assert.equal((await upload('video/mp4', 'x', {})).status, 401);
  assert.equal((await upload('text/html', 'x')).status, 400);
  assert.equal((await upload('video/mp4', '')).status, 400);
  const vid = (await (await upload('video/mp4', 'spørsmål')).json()).name;
  const aVid = (await (await upload('video/quicktime', 'svar')).json()).name;
  assert.match(aVid, /\.mp4$/);
  assert.equal(await (await fetch(srv.base + '/uploads/' + vid)).text(), 'spørsmål');

  const save = clue => fetch(srv.base + '/api/board', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ boards: [{ name: 'B', categories: [{ name: 'K', clues: [clue, { value: 200, q: 'q', a: 'a', img: 'x.png' }] }] }] }),
  });
  assert.equal((await save({ value: 100, vid: '../server.js', a: 'a' })).status, 400);
  assert.equal((await save({ value: 100, vid, aVid, imgTiles: false })).status, 200); // video holder som spørsmål og svar
  const saved = JSON.parse(fs.readFileSync(path.join(srv.dir, 'board.json'), 'utf8')).boards[0].categories[0].clues;
  assert.deepEqual([saved[0].vids, saved[0].aVids, saved[0].vid, saved[0].imgTiles, saved[1].imgTiles], [[vid], [aVid], undefined, false, true]);

  const admin = await mkAdmin(srv), display = await mkDisplay(srv), player = await mkPlayer(srv, 'Lag');
  admin.act('start');
  admin.act('select', { c: 0, r: 0 });
  await display.waitState(s => s.current?.video.playing && s.current.phase === 'open', 3000, 'autostart');
  assert.equal(display.state.current.vids[0], vid);
  assert.equal(display.state.current.aVids.length, 0);
  assert.equal(player.state.current.vids, undefined);

  admin.act('video', { side: 'a', cmd: 'play' }); // ikke lov før svaret er vist
  admin.act('video', { side: 'q', cmd: 'pause' });
  await admin.waitState(s => s.current.video.playing === false);
  assert.equal(admin.state.current.video.side, 'q');

  // Spilles ferdig, og kan startes om igjen så mange ganger man vil
  for (let i = 0; i < 3; i++) {
    const before = admin.state.current.video.nonce;
    admin.act('video', { side: 'q', cmd: 'play' });
    await admin.waitState(s => s.current.video.playing);
    display.send({ type: 'display', action: 'videoEnded', nonce: admin.state.current.video.nonce });
    await admin.waitState(s => s.current.video.ended);
    if (i) assert.ok(admin.state.current.video.nonce > before);
  }

  admin.act('reveal');
  await display.waitState(s => s.current.video.side === 'a' && s.current.video.playing);
  assert.deepEqual(display.state.current.aVids, [aVid]);
  admin.act('video', { side: 'q', cmd: 'restart' });
  await admin.waitState(s => s.current.video.side === 'q' && s.current.video.playing);

  // Flere videoer: kan velges fritt, og neste starter når en er ferdig
  admin.act('close');
  assert.equal((await save({ value: 100, q: 'q', vids: [vid, aVid, vid], aVids: [vid, aVid] })).status, 200);
  assert.equal((await save({ value: 100, q: 'q', a: 'a', vids: Array(11).fill(vid) })).status, 400);
  assert.equal((await save({ value: 100, q: 'q', a: 'a', vids: ['../x.mp4'] })).status, 400);
  admin.act('start');
  admin.act('select', { c: 0, r: 0 });
  await admin.waitState(s => s.current && !s.current.pending);
  admin.act('video', { side: 'q', i: 2, cmd: 'restart' });
  await admin.waitState(s => s.current.video.i === 2 && s.current.video.playing);
  admin.act('video', { side: 'q', i: 7, cmd: 'restart' }); // finnes ikke: ignoreres
  admin.act('video', { side: 'q', i: 1, cmd: 'restart' });
  await admin.waitState(s => s.current.video.i === 1);
  await sleep(1300); // testserveren har 1 s buzzer-tid: videoruter skal likevel ikke avsløre svaret av seg selv
  assert.equal(admin.state.current.phase, 'open');
  assert.equal(admin.state.current.deadline, null);
  admin.act('reveal');
  await display.waitState(s => s.current?.video.side === 'a' && s.current.video.i === 0 && s.current.video.playing);
  display.send({ type: 'display', action: 'videoEnded', nonce: display.state.current.video.nonce });
  await display.waitState(s => s.current.video.i === 1 && s.current.video.playing);

  // Uten svarvideo vises ingen video i svaret
  admin.act('close');
  assert.equal((await save({ value: 100, q: 'q', a: 'a', vid })).status, 200); // gammelt feltnavn godtas
  admin.act('start');
  admin.act('select', { c: 0, r: 0 });
  await admin.waitState(s => s.current && !s.current.pending);
  admin.act('reveal');
  await display.waitState(s => s.current?.phase === 'revealed');
  assert.equal(display.state.current.video.side, null);
  assert.deepEqual(display.state.current.vids, [vid]);

  admin.act('close');
  admin.act('select', { c: 0, r: 1 });
  await display.waitState(s => s.current?.r === 1);
  assert.equal(display.state.current.imgTiles, true);
  assert.deepEqual(srv.errors(), []);
});
