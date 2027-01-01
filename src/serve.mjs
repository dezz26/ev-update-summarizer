// Local preview of dist/ at http://localhost:4173
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
};
createServer(async (req, res) => {
  const file = FILES[req.url.split('?')[0]];
  try {
    if (!file) throw new Error('not found');
    const body = await readFile(`dist/${file[0]}`);
    res.writeHead(200, { 'Content-Type': file[1] }).end(body);
  } catch {
    res.writeHead(404).end('Not found. Run npm run build first.');
  }
}).listen(4173, '127.0.0.1', () => console.log('http://localhost:4173'));
