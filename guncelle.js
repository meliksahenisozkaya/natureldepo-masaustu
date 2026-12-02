// Stok & Analiz — otomatik güncelleme
// Windows: yeni sürüm arka planda iner; menüde ve pencerenin altında "Güncellemeyi kur" çıkar.
// Mac: Apple imzası olmadığı için kendi kendine kurulamaz; yeni sürüm çıkınca indirme bağlantısı sunulur.
const { app, dialog, shell, net, BrowserWindow } = require('electron');

const AD = 'Stok & Analiz';
const SAHIP = 'meliksahenisozkaya';
const DEPO = 'natureldepo-masaustu';
const ARALIK = 4 * 60 * 60 * 1000; // 4 saatte bir kontrol

// durum.tur: 'yok' | 'iniyor' | 'hazir' | 'mac'
let durum = { tur: 'yok' };
let dinleyici = () => {};
let elle = false;
let autoUpdater = null;

const pencere = () => BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
function mesaj(o) { const p = pencere(); return p ? dialog.showMessageBox(p, o) : dialog.showMessageBox(o); }
function degis(d) { durum = d; try { dinleyici(durum); } catch (e) { /* yok say */ } }

function sayilar(v) { return String(v || '').replace(/^[^\d]*/, '').split('.').map(n => parseInt(n, 10) || 0); }
function yeniMi(uzak, yerel) {
  const a = sayilar(uzak), b = sayilar(yerel);
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
  return false;
}
const guncelMesaji = () => mesaj({ type: 'info', message: AD + ' güncel', detail: 'Kullandığınız sürüm (' + app.getVersion() + ') en son sürüm.' });
const hataMesaji = (h) => mesaj({ type: 'warning', message: 'Güncelleme denetlenemedi', detail: 'İnternet bağlantınızı kontrol edip daha sonra tekrar deneyin.\n\n' + (h && h.message ? h.message : '') });

// ---------- Windows ----------
function windowsKur() {
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-not-available', () => { if (elle) guncelMesaji(); elle = false; });
  autoUpdater.on('update-available', (b) => {
    degis({ tur: 'iniyor', surum: b.version, yuzde: 0 });
    if (elle) mesaj({ type: 'info', message: 'Yeni sürüm indiriliyor', detail: 'Sürüm ' + b.version + ' arka planda indiriliyor. Hazır olunca pencerenin altında "Güncellemeyi kur" düğmesi çıkacak.' });
    elle = false;
  });
  autoUpdater.on('download-progress', (p) => {
    if (durum.tur === 'iniyor') degis({ ...durum, yuzde: Math.round(p.percent || 0) });
  });
  autoUpdater.on('error', (h) => {
    if (durum.tur === 'iniyor') degis({ tur: 'yok' });
    if (elle) hataMesaji(h);
    elle = false;
  });
  autoUpdater.on('update-downloaded', async (b) => {
    const ilk = durum.tur !== 'hazir';
    degis({ tur: 'hazir', surum: b.version });
    if (!ilk) return;
    const c = await mesaj({
      type: 'info',
      buttons: ['Şimdi yeniden başlat', 'Sonra'],
      defaultId: 0, cancelId: 1,
      message: AD + ' ' + b.version + ' hazır',
      detail: 'Güncellemeyi kurmak için uygulama birkaç saniyeliğine kapanıp yeniden açılacak.\n\n"Sonra" derseniz pencerenin altındaki "Güncellemeyi kur" düğmesinden ya da üst menüden istediğiniz zaman kurabilirsiniz. Uygulamayı kapattığınızda da kendiliğinden kurulur.'
    });
    if (c.response === 0) kur();
  });
}

// ---------- Mac ----------
async function macKontrol() {
  try {
    const r = await net.fetch('https://api.github.com/repos/' + SAHIP + '/' + DEPO + '/releases/latest', {
      headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'StokAnaliz' }
    });
    if (!r.ok) throw new Error('Sunucu yanıtı: ' + r.status);
    const s = await r.json();
    const surum = String(s.tag_name || '').replace(/^v/, '');
    const dmg = (s.assets || []).find(a => /\.dmg$/i.test(a.name));
    if (!yeniMi(surum, app.getVersion()) || !dmg) { if (elle) guncelMesaji(); return; }
    const ilk = durum.surum !== surum;
    degis({ tur: 'mac', surum, adres: dmg.browser_download_url });
    if (ilk || elle) kur();
  } catch (h) {
    if (elle) hataMesaji(h);
  } finally {
    elle = false;
  }
}

function denetle() {
  if (process.platform === 'darwin') return macKontrol();
  if (autoUpdater) autoUpdater.checkForUpdates().catch(() => { elle = false; });
}

// "Güncellemeyi kur" düğmesi / menüsü
async function kur() {
  if (durum.tur === 'hazir' && autoUpdater) return setImmediate(() => autoUpdater.quitAndInstall(true, true));
  if (durum.tur === 'mac') {
    const c = await mesaj({
      type: 'info',
      buttons: ['Yeni sürümü indir', 'Sonra'],
      defaultId: 0, cancelId: 1,
      message: AD + ' ' + durum.surum + ' çıktı',
      detail: 'Şu an ' + app.getVersion() + ' sürümünü kullanıyorsunuz. İnen dosyayı açıp ' + AD + ' uygulamasını yine Uygulamalar klasörüne sürükleyin ve "Değiştir" deyin.'
    });
    if (c.response === 0) shell.openExternal(durum.adres);
    return;
  }
  if (durum.tur === 'iniyor') {
    return mesaj({ type: 'info', message: 'Güncelleme iniyor', detail: 'Sürüm ' + durum.surum + ' indiriliyor (%' + (durum.yuzde || 0) + '). Bitince haber vereceğim.' });
  }
  elleDenetle();
}

function elleDenetle() {
  if (!app.isPackaged) return mesaj({ type: 'info', message: 'Geliştirme sürümünde güncelleme denetlenmez.' });
  if (durum.tur !== 'yok') return kur();
  elle = true;
  denetle();
}

function baslat(cb) {
  if (cb) dinleyici = cb;
  if (!app.isPackaged) return;
  if (process.platform === 'win32') windowsKur();
  setTimeout(denetle, 8000);
  setInterval(denetle, ARALIK);
}

module.exports = { baslat, elleDenetle, kur, durum: () => durum };
