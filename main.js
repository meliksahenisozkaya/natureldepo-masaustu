// Naturel Depo — masaüstü uygulaması (Windows + macOS)
// Canlı siteyi (natureldepo.vercel.app) kendi penceresinde açar.
// Veriler bulutta kalır; site güncellendiğinde uygulama da kendiliğinden güncel olur.
const { app, BrowserWindow, Menu, shell, session, systemPreferences, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const guncelle = require('./guncelle');
const KOR = fs.readFileSync(path.join(__dirname, 'kor.css'), 'utf8'); // Personel Takibi görünümü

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
    backgroundColor: '#0a0807',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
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

  // Her sayfa yüklenişinde güncelleme şeridini yeniden göster
  // Görünüm: her sayfa açılışında Kor temasını ekle (sitenin işleyişine dokunmaz)
  pencere.webContents.on('dom-ready', () => { if (siteMi(pencere.webContents.getURL())) pencere.webContents.insertCSS(KOR).catch(() => {}); });
  pencere.webContents.on('did-finish-load', seritGoster);
  pencere.webContents.on('did-finish-load', yonetimDugmesi);
  // Kısayollar sayfa tuşları yakalasa bile çalışsın
  pencere.webContents.on('before-input-event', (e, g) => {
    if (g.type !== 'keyDown' || !(g.control || g.meta) || !g.shift || g.alt) return;
    const t = String(g.key || '').toLowerCase();
    if (t === 'y') { e.preventDefault(); git('yonetim'); }
    else if (t === 'a') { e.preventDefault(); git(''); }
  });
  pencere.webContents.on('did-navigate-in-page', seritGoster);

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
                detail: 'Barkod okutmak için Sistem Ayarları → Gizlilik ve Güvenlik → Kamera bölümünden "Stok & Analiz" uygulamasına izin verin.'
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

function git(hash) {
  if (!pencere || pencere.isDestroyed()) return;
  if (siteMi(pencere.webContents.getURL())) {
    // aynı adrese tekrar gidilse de ekran yenilensin
    const kod = '(function(h){if(location.hash.replace("#","")===h){location.hash="";}setTimeout(function(){location.hash=h;},30);})(' + JSON.stringify(hash) + ');';
    pencere.webContents.executeJavaScript(kod).catch(() => {});
  } else {
    pencere.loadURL(ADRES + (hash ? '#' + hash : ''));
  }
}

// Ana ekranın sol alt köşesinde "Yönetim Paneli" düğmesi (yalnızca programda; sitenin işleyişine dokunmaz)
function yonetimDugmesi() {
  if (!pencere || pencere.isDestroyed() || !siteMi(pencere.webContents.getURL())) return;
  const kod = '(function(){if(document.getElementById("sa-yonetim"))return;' +
    'var b=document.createElement("button");b.id="sa-yonetim";b.type="button";b.title="Yönetim paneline gir (Ctrl+Shift+Y)";' +
    'b.innerHTML=\'<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg><span>Yönetim Paneli</span>\';' +
    'b.style.cssText="position:fixed;left:16px;bottom:16px;z-index:2147483000;display:flex;align-items:center;gap:8px;padding:9px 15px 9px 12px;border-radius:999px;border:1px solid #f97316;background:rgba(20,18,16,.92);color:#fff;font:600 13.5px -apple-system,Segoe UI,Roboto,Arial,sans-serif;cursor:pointer;box-shadow:0 8px 22px rgba(0,0,0,.45);backdrop-filter:blur(8px)";' +
    'b.onmouseenter=function(){b.style.background="#f97316";};b.onmouseleave=function(){b.style.background="rgba(20,18,16,.92)";};' +
    'b.onclick=function(){if(location.hash==="#yonetim"){location.hash="";}setTimeout(function(){location.hash="yonetim";},30);};' +
    'document.body.appendChild(b);' +
    'function yer(){var ana=document.getElementById("e-secim"),pin=document.getElementById("pin-ekran");var g=ana&&!ana.classList.contains("gizli")&&ana.offsetParent!==null&&!(pin&&!pin.classList.contains("gizli"))&&location.hash!=="#yonetim";b.style.display=g?"flex":"none";' +
    'var n=[].slice.call(document.querySelectorAll("nav")).filter(function(x){var r=x.getBoundingClientRect();return r.height>0&&r.bottom>=innerHeight-2&&r.width>innerWidth/2;})[0];' +
    'b.style.bottom=(n?(n.getBoundingClientRect().height+12):16)+"px";}' +
    'yer();addEventListener("hashchange",function(){setTimeout(yer,60);});addEventListener("resize",yer);setInterval(yer,1500);})();';
  pencere.webContents.executeJavaScript(kod).catch(() => {});
}

// Güncelleme şeridi: pencerenin altında, yeni sürüm varken görünür
function seritGoster() {
  if (!pencere || pencere.isDestroyed() || !siteMi(pencere.webContents.getURL())) return;
  const d = guncelle.durum();
  let metin = '', dugme = '';
  if (d.tur === 'hazir') { metin = 'Yeni sürüm ' + d.surum + ' indirildi.'; dugme = 'Güncellemeyi kur'; }
  else if (d.tur === 'mac') { metin = 'Yeni sürüm ' + d.surum + ' çıktı.'; dugme = 'İndir'; }
  else if (d.tur === 'iniyor') { metin = 'Yeni sürüm ' + d.surum + ' indiriliyor… %' + (d.yuzde || 0); }
  const kod = '(function(m,b){var s=document.getElementById("sa-guncelleme");' +
    'if(!m){if(s)s.remove();return;}' +
    'if(!s){s=document.createElement("div");s.id="sa-guncelleme";' +
    's.style.cssText="position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:14px;padding:10px 12px 10px 18px;border-radius:999px;background:linear-gradient(180deg,rgba(40,24,14,.96),rgba(22,16,12,.96));color:#fff;border:0;box-shadow:inset 0 0 0 1px rgba(255,138,61,.35),0 0 24px rgba(255,90,20,.25),0 12px 30px rgba(0,0,0,.5);font:600 14px -apple-system,Segoe UI,Roboto,Arial,sans-serif";' +
    'document.body.appendChild(s);}' +
    's.innerHTML="";var t=document.createElement("span");t.textContent=m;s.appendChild(t);' +
    'if(b){var k=document.createElement("button");k.textContent=b;k.style.cssText="border:0;border-radius:999px;padding:8px 16px;background:linear-gradient(180deg,#ff7a2e,#ff5a14 55%,#e84a0c);box-shadow:0 0 16px rgba(255,90,20,.35);color:#fff;font:700 14px inherit;cursor:pointer";' +
    'k.onclick=function(){window.stokAnalizUygulama&&window.stokAnalizUygulama.guncellemeyiKur();};s.appendChild(k);}' +
    '})(' + JSON.stringify(metin) + ',' + JSON.stringify(dugme) + ');';
  pencere.webContents.executeJavaScript(kod).catch(() => {});
}

function menuKur() {
  const mac = process.platform === 'darwin';
  const d = guncelle.durum();
  const guncelOge = d.tur === 'hazir' ? { label: '⬇ Güncellemeyi Kur (' + d.surum + ')', click: () => guncelle.kur() }
    : d.tur === 'mac' ? { label: '⬇ Yeni Sürümü İndir (' + d.surum + ')', click: () => guncelle.kur() }
    : d.tur === 'iniyor' ? { label: 'Güncelleme iniyor… %' + (d.yuzde || 0), enabled: false }
    : { label: 'Güncellemeleri Denetle…', click: () => guncelle.elleDenetle() };

  const uygulama = {
    label: mac ? 'Stok & Analiz' : 'Uygulama',
    submenu: [
      ...(mac ? [{ role: 'about', label: 'Stok & Analiz Hakkında' }, { type: 'separator' }] : []),
      { label: 'Ana Ekran', accelerator: 'CmdOrCtrl+Shift+A', click: () => git('') },
      { label: 'Yönetim Paneli', accelerator: 'CmdOrCtrl+Shift+Y', click: () => git('yonetim') },
      { type: 'separator' },
      guncelOge,
      { label: 'Sürüm ' + app.getVersion(), enabled: false },
      { type: 'separator' },
      ...(mac ? [{ role: 'hide', label: 'Gizle' }, { role: 'hideOthers', label: 'Diğerlerini Gizle' }, { type: 'separator' }] : []),
      { role: 'quit', label: 'Çık' }
    ]
  };
  const sablon = [
    uygulama,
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
    // Yeni sürüm hazırsa menü çubuğunda doğrudan görünsün
    ...((d.tur === 'hazir' || d.tur === 'mac') ? [{ label: d.tur === 'hazir' ? '⬇ Güncellemeyi Kur' : '⬇ Yeni Sürüm', submenu: [guncelOge] }] : [])
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(sablon));
}

app.setName('Naturel Depo');
app.setAboutPanelOptions({ applicationName: 'Stok & Analiz', applicationVersion: app.getVersion(), copyright: 'Özkaya Gıda' });

app.whenReady().then(() => {
  izinleriAyarla();
  menuKur();
  pencereAc();
  ipcMain.on('guncelleme-kur', () => guncelle.kur());
  let son = '';
  guncelle.baslat((d) => {
    const anahtar = d.tur + '|' + d.surum + '|' + Math.floor((d.yuzde || 0) / 10);
    if (anahtar === son) return;
    son = anahtar;
    menuKur();
    seritGoster();
  });
});

// Pencere kapanınca uygulama tamamen kapanır (Mac dahil)
app.on('window-all-closed', () => app.quit());
