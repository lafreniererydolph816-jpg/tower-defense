const h = require('http'), fs = require('fs'), p = require('path');
const ROOT = p.dirname(require.main.filename);
const MIME = { html: 'text/html', css: 'text/css', js: 'application/javascript' };
h.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const f   = p.join(ROOT, url === '/' ? '/index.html' : url);
  const ext = p.extname(f).slice(1);
  try {
    const data = fs.readFileSync(f);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
    res.end(data);
  } catch (e) {
    res.writeHead(404);
    res.end('Not found');
  }
}).listen(5500, () => console.log('Server running at http://127.0.0.1:5500'));
