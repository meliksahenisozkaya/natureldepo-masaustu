// Naturel Depo — masaüstü uygulaması (Windows + macOS)
// Canlı siteyi (natureldepo.vercel.app) kendi penceresinde açar.
// Veriler bulutta kalır; site güncellendiğinde uygulama da kendiliğinden güncel olur.
const { app, BrowserWindow, Menu, shell, session, systemPreferences, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const guncelle = require('./guncelle');

const ADRES = 'https://natureldepo.vercel.app/';
const ALAN = 'natureldepo.vercel.app';

let pencere = null;

// Aynı anda tek pencere
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (pencere) {
      if (pencere.isMinimized()) pencere.restore();
      pencere.focus();
    }
  });
}

// Pencere boyutunu hatırla
const ayarDosyasi = () => path.join(app.getPath('userData'), 'pencere.json');
function boyutOku() {
  try { return JSON.parse(fs.readFileSync(ayarDosyasi(), 'utf8')); } catch (e) { return null; }
}
function boyutYaz() {
  if (!pencere || pencere.isDestroyed()) return;
  try {
    fs.writeFileSync(ayarDosyasi(), JSON.stringify({ ...pencere.getNormalBounds(), buyuk: pencere.isMaximized() }));
  } catch (e) { /* önemli değil */ }
}

function siteMi(url) {
  try { return new URL(url).hostname === ALAN; } catch (e) { return false; }
}

function hataGoster(neden) {
  if (!pencere || pencere.isDestroyed()) return;
  pencere.loadFile(path.join(__dirname, 'hata.html'), { query: { neden: String(neden || '') } });
}

function pencereAc() {
  const b = boyutOku() || { width: 1360, height: 860 };
  pencere = new BrowserWindow({
    x: b.x, y: b.y, width: b.width || 1360, height: b.height || 860,
    minWidth: 900, minHeight: 600,
    title: 'Stok & Analiz',
    backgroundColor: '#0e0e10',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  if (b.buyuk) pencere.maximize();
  pencere.once('ready-to-show', () => pencere.show());
  pencere.on('close', boyutYaz);

  // Bağlantı yoksa / site açılmazsa Türkçe hata sayfası
  pencere.webContents.on('did-fail-load', (e, kod, aciklama, url, anaCerceve) => {
    if (!anaCerceve || kod === -3) return; // -3: iptal edilen yükleme
    hataGoster(aciklama);
  });

  // Site dışı bağlantılar varsayılan tarayıcıda açılsın
  pencere.webContents.setWindowOpenHandler(({ url }) => {
    if (siteMi(url) || url === 'about:blank') {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: path.join(__dirname, 'build', 'icon.png') } };
    }
    if (/^https?:|^mailto:|^tel:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  pencere.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') || siteMi(url)) return;
    e.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });

  pencere.on('page-title-updated', e => e.preventDefault());   // pencere adı hep "Stok & Analiz"
  pencere.loadURL(ADRES);
}

// Barkod okuma için kamera izni
function izinleriAyarla() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler(async (wc, izin, cevap, ayrinti) => {
    const kaynak = (ayrinti && (ayrinti.requestingUrl || ayrinti.securityOrigin)) || wc.getURL();
    if (!siteMi(kaynak)) return cevap(false);
    if (izin === 'media') {
      if (process.platform === 'darwin') {
        try {
          const durum = systemPreferences.getMediaAccessStatus('camera');
          if (durum !== 'granted') {
            const ok = await systemPreferences.askForMediaAccess('camera');
            if (!ok) {
              dialog.showMessageBox(pencere, {
                type: 'warning',
                message: 'Kamera izni verilmedi',
                detail: 'Barkod okutmak için Sistem Ayarları → Gizlilik ve Güvenlik → Kamera bölümünden "Naturel Depo" uygulamasına izin verin.'
              });
              return cevap(false);
            }
          }
        } catch (e) { /* eski macOS */ }
      }
      return cevap(true);
    }
    cevap(['clipboard-read', 'clipboard-sanitized-write', 'notifications', 'fullscreen'].includes(izin));
  });
  ses.setPermissionCheckHandler((wc, izin, kaynak) => siteMi(kaynak) && ['media', 'clipboard-read', 'clipboard-sanitized-write', 'notifications', 'fullscreen'].includes(izin));
}

function menuKur() {
  const mac = process.platform === 'darwin';
  const sablon = [
    ...(mac ? [{
      label: 'Stok & Analiz',
      submenu: [
        { role: 'about', label: 'Stok & Analiz Hakkında' },
        { label: 'Güncellemeleri Denetle…', click: () => guncelle.elleDenetle() },
        { type: 'separator' },
        { role: 'hide', label: 'Gizle' },
        { role: 'hideOthers', label: 'Diğerlerini Gizle' },
        { type: 'separator' },
        { role: 'quit', label: 'Çık' }
      ]
    }] : []),
    {
      label: 'Düzen',
      submenu: [
        { role: 'undo', label: 'Geri Al' },
        { role: 'redo', label: 'Yinele' },
        { type: 'separator' },
        { role: 'cut', label: 'Kes' },
        { role: 'copy', label: 'Kopyala' },
        { role: 'paste', label: 'Yapıştır' },
        { role: 'selectAll', label: 'Tümünü Seç' }
      ]
    },
    {
      label: 'Görünüm',
      submenu: [
        { label: 'Ana Ekran', click: () => pencere && pencere.loadURL(ADRES) },
        { role: 'reload', label: 'Yenile' },
        { role: 'forceReload', label: 'Tamamen Yenile' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Normal Boyut' },
        { role: 'zoomIn', label: 'Yakınlaştır' },
        { role: 'zoomOut', label: 'Uzaklaştır' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tam Ekran' }
      ]
    },
    {
      label: 'Pencere',
      submenu: [
        { role: 'minimize', label: 'Simge Durumuna Küçült' },
        { role: 'close', label: 'Kapat' }
      ]
    },
    ...(mac ? [] : [{
      label: 'Yardım',
      submenu: [
        { label: 'Güncellemeleri Denetle…', click: () => guncelle.elleDenetle() },
        { type: 'separator' },
        { label: 'Sürüm ' + app.getVersion(), enabled: false }
      ]
    }])
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(sablon));
}

app.setName('Naturel Depo');
app.setAboutPanelOptions({ applicationName: 'Stok & Analiz', applicationVersion: app.getVersion(), copyright: 'Özkaya Gıda' });

app.whenReady().then(() => {
  izinleriAyarla();
  menuKur();
  pencereAc();
  guncelle.baslat();
});

// Pencere kapanınca uygulama tamamen kapanır (Mac dahil)
app.on('window-all-closed', () => app.quit());
