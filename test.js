const assert = require('assert');
const app = require('./server');
const s = app.listen(0, async () => {
  try {
    const base = 'http://localhost:' + s.address().port;
    const h = await fetch(base + '/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual((await h.json()).status, 'ok');
    const v = await fetch(base + '/vote/cats', { method: 'POST' });
    assert.strictEqual(v.status, 200);
    console.log('All tests passed');
    process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
});
