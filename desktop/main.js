// Stremie for Windows: the Expo web build (`npx expo export --platform web`) inside an Electron window.
const { app, BrowserWindow, net, protocol, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const WEB_ROOT = path.join(__dirname, 'web');
const ORIGIN = 'app://stremie';

// Serve the web build from app://stremie/ so expo-router's URL routing works (file:// would break it).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

// One window only; a second launch focuses the first.
if (!app.requestSingleInstanceLock()) app.quit();

function serveWebBuild() {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    let file = path.normalize(path.join(WEB_ROOT, decodeURIComponent(pathname)));
    if (!file.startsWith(WEB_ROOT)) return new Response('Not found', { status: 404 });
    // Unknown paths are app routes (e.g. /title/movie/123): hand them to index.html.
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(WEB_ROOT, 'index.html');
    return net.fetch(pathToFileURL(file).toString());
  });
}

// The app calls TMDB, AllDebrid and Stremio addons straight from the page. Not every one of them sends
// CORS headers, so answer CORS for them here, as the iOS and Android apps never need it.
function allowCrossOrigin() {
  const ses = session.defaultSession;
  ses.webRequest.onHeadersReceived({ urls: ['https://*/*', 'http://*/*'] }, (details, callback) => {
    const headers = { ...details.responseHeaders };
    for (const k of Object.keys(headers)) if (/^access-control-/i.test(k)) delete headers[k];
    // "*" rather than our own origin: after a cross-origin redirect (Cinemeta sends its catalog requests on to
    // another host) Chromium sends the follow-up request with Origin "null", which only "*" matches.
    // The app never sends cookies cross-origin, so "*" is allowed for every request it makes.
    headers['Access-Control-Allow-Origin'] = ['*'];
    headers['Access-Control-Allow-Headers'] = ['*, Authorization'];
    headers['Access-Control-Allow-Methods'] = ['GET, POST, PUT, PATCH, DELETE, OPTIONS'];
    // Some APIs reject the preflight itself; treat it as OK since the real request follows.
    const ok = details.method === 'OPTIONS' ? 'HTTP/1.1 204 No Content' : details.statusLine;
    callback({ responseHeaders: headers, statusLine: ok });
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 400,
    minHeight: 600,
    backgroundColor: '#0b0b10',
    title: 'Stremie',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true },
  });

  // Links that leave the app (AllDebrid PIN page, trailers, external players) open in the default
  // browser or the app registered for them, never inside Stremie.
  const external = (url) => {
    if (!url.startsWith(ORIGIN)) {
      shell.openExternal(url).catch(() => {});
      return true;
    }
    return false;
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (external(url)) e.preventDefault();
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });

  win.loadURL(`${ORIGIN}/`);
  return win;
}

app.whenReady().then(() => {
  serveWebBuild();
  allowCrossOrigin();
  let win = createWindow();
  app.on('second-instance', () => {
    if (win.isDestroyed()) win = createWindow();
    if (win.isMinimized()) win.restore();
    win.focus();
  });
});

app.on('window-all-closed', () => app.quit());
