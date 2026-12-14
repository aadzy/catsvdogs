const express = require('express');
const client = require('prom-client');

const app = express();
const PORT = process.env.PORT || 3000;
const VERSION = process.env.APP_VERSION || 'v1';
const TITLE = process.env.APP_TITLE || 'Cats vs Dogs';   // later set via ConfigMap
const BG = process.env.BG_COLOR || '#f4f4f4';            // later set via ConfigMap
const mem = { cats: 0, dogs: 0 };                        // in-memory fallback store
let col = null;                                          // Mongo collection if configured

// Prometheus metrics
client.collectDefaultMetrics();
const votes = new client.Counter({ name: 'catsvdogs_votes_total', help: 'Votes cast', labelNames: ['choice'] });
const reqs = new client.Counter({ name: 'catsvdogs_http_requests_total', help: 'HTTP requests', labelNames: ['route', 'status'] });
app.use((req, res, next) => { res.on('finish', () => reqs.inc({ route: req.path, status: res.statusCode })); next(); });

async function initDb() {
  if (!process.env.MONGO_URL) return;
  const { MongoClient } = require('mongodb');
  for (let i = 0; i < 15; i++) {                         // retry until Mongo is up
    try {
      const c = new MongoClient(process.env.MONGO_URL);
      await c.connect();
      col = c.db('catsvdogs').collection('votes');
      console.log('Connected to MongoDB');
      return;
    } catch (e) { console.log('Mongo not ready, retrying...'); await new Promise(r => setTimeout(r, 2000)); }
  }
}
async function addVote(choice) {
  if (col) await col.updateOne({ _id: choice }, { $inc: { count: 1 } }, { upsert: true });
  else mem[choice]++;
}
async function getVotes() {
  if (!col) return { ...mem };
  const r = { cats: 0, dogs: 0 };
  for await (const d of col.find()) r[d._id] = d.count;
  return r;
}

app.get('/health', (req, res) => res.json({ status: 'ok', version: VERSION, store: col ? 'mongodb' : 'memory',
  secretLoaded: !!process.env.DB_PASSWORD }));
app.get('/api/votes', async (req, res) => res.json(await getVotes()));
app.post('/vote/:choice', async (req, res) => {
  const c = req.params.choice;
  if (!['cats', 'dogs'].includes(c)) return res.status(400).json({ error: 'cats or dogs only' });
  await addVote(c); votes.inc({ choice: c });
  res.json(await getVotes());
});
app.get('/metrics', async (req, res) => { res.set('Content-Type', client.register.contentType); res.end(await client.register.metrics()); });
app.get('/crash', (req, res) => { res.send('crashing'); setTimeout(() => process.exit(1), 100); });   // failure simulation
app.get('/burn', (req, res) => { const end = Date.now() + 20000; while (Date.now() < end) {} res.send('burned'); }); // CPU load simulation

app.get('/', (req, res) => {
  res.send(`<!doctype html><html><head><title>${TITLE}</title></head>
  <body style="font-family:sans-serif;text-align:center;background:${BG};padding-top:40px">
    <h1>${TITLE}</h1>
    <p>Version: <b>${VERSION}</b> | Store: <b>${col ? 'mongodb' : 'memory'}</b> | Pod: <b>${process.env.HOSTNAME || 'local'}</b></p>
    <button style="font-size:22px;margin:10px" onclick="vote('cats')">Vote for Cats</button>
    <button style="font-size:22px;margin:10px" onclick="vote('dogs')">Vote for Dogs</button>
    <h2 id="r">Cats: 0 | Dogs: 0</h2>
    <script>
      async function show(d){ document.getElementById('r').innerText = 'Cats: ' + d.cats + ' | Dogs: ' + d.dogs; }
      async function vote(c){ show(await (await fetch('/vote/' + c, { method: 'POST' })).json()); }
      fetch('/api/votes').then(r => r.json()).then(show);
    </script>
  <p style="margin-top:40px;color:#888">DevOps ETE - Cats vs Dogs</p></body></html>`);
});

module.exports = app;
if (require.main === module) initDb().then(() => app.listen(PORT, () => console.log('Listening on ' + PORT)));
