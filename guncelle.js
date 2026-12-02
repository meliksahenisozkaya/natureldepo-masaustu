// Naturel Depo — otomatik güncelleme
// Windows: yeni sürüm arka planda iner, tek tıkla (ya da uygulama kapanınca) kurulur.
// Mac: Apple imzası olmadığı için kendi kendine kurulamaz; yeni sürüm çıkınca indirme bağlantısı sunulur.
const { app, dialog, shell, net, BrowserWindow } = require('electron');

const SAHIP = 'meliksahenisozkaya';
const DEPO = 'natureldepo-masaustu';
const ARALIK = 4 * 60 * 60 * 1000; // 4 saatte bir kontrol

let elle = false;         // kullanıcı menüden mi sordu
let bekleyen = false;     // Windows'ta inmiş güncelleme var mı
let macBildirilen = null; // Mac'te aynı sürüm için tekrar tekrar sormasın

const pencere = () => BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null;
function mesaj(o) { const p = pencere(); return p ? dialog.showMessageBox(p, o) : dialog.showMessageBox(o); }

function sayilar(v) { return String(v || '').replace(/^[^\d]*/, '').split('.').map(n => parseInt(n, 10) || 0); }
function yeniMi(uzak, yerel) {
  const a = sayilar(uzak), b = sayilar(yerel);
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
  return false;
}

// ---------- Windows ----------
let autoUpdater = null;
function windowsKur() {
  autoUpdater = require('electron-updater').autoUpdater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-not-available', () => {
    if (elle) mesaj({ type: 'info', message: 'Stok & Analiz güncel', detail: 'Kullandığınız sürüm (' + app.getVersion() + ') en son sürüm.' });
    elle = false;
  });
  autoUpdater.on('update-available', (b) => {
    if (elle) mesaj({ type: 'info', message: 'Yeni sürüm indiriliyor', detail: 'Sürüm ' + b.version + ' arka planda indiriliyor. Hazır olunca haber vereceğim.' });
    elle = false;
  });
  autoUpdater.on('error', (h) => {
    if (elle) mesaj({ type: 'warning', message: 'Güncelleme denetlenemedi', detail: 'İnternet bağlantınızı kontrol edip daha sonra tekrar deneyin.\n\n' + (h && h.message ? h.message : '') });
    elle = false;
  });
  autoUpdater.on('update-downloaded', async (b) => {
    if (bekleyen) return;
    bekleyen = true;
    const c = await mesaj({
      type: 'info',
      buttons: ['Şimdi yeniden başlat', 'Sonra'],
      defaultId: 0, cancelId: 1,
      message: 'Stok & Analiz ' + b.version + ' hazır',
      detail: 'Güncellemeyi kurmak için uygulama birkaç saniyeliğine kapanıp yeniden açılacak. "Sonra" derseniz uygulamayı kapattığınızda kendiliğinden kurulur.'
    });
    if (c.response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true));
  });
}

// ---------- Mac ----------
async function macKontrol() {
  try {
    const r = await net.fetch('https://api.github.com/repos/' + SAHIP + '/' + DEPO + '/releases/latest', {
      headers: { 'Accept': 'application/vnd.github+json', 'User-Agent': 'NaturelDepo' }
    });
    if (!r.ok) throw new Error('Sunucu yanıtı: ' + r.status);
    const s = await r.json();
    const surum = String(s.tag_name || '').replace(/^v/, '');
    const dmg = (s.assets || []).find(a => /\.dmg$/i.test(a.name));
    if (!yeniMi(surum, app.getVersion()) || !dmg) {
      if (elle) mesaj({ type: 'info', message: 'Stok & Analiz güncel', detail: 'Kullandığınız sürüm (' + app.getVersion() + ') en son sürüm.' });
      return;
    }
    if (!elle && macBildirilen === surum) return;
    macBildirilen = surum;
    const c = await mesaj({
      type: 'info',
      buttons: ['Yeni sürümü indir', 'Sonra'],
      defaultId: 0, cancelId: 1,
      message: 'Stok & Analiz ' + surum + ' çıktı',
      detail: 'Şu an ' + app.getVersion() + ' sürümünü kullanıyorsunuz. İnen dosyayı açıp Stok & Analiz\'i yine Uygulamalar klasörüne sürükleyin ve "Değiştir" deyin.'
    });
    if (c.response === 0) shell.openExternal(dmg.browser_download_url);
  } catch (h) {
    if (elle) mesaj({ type: 'warning', message: 'Güncelleme denetlenemedi', detail: 'İnternet bağlantınızı kontrol edip daha sonra tekrar deneyin.\n\n' + (h && h.message ? h.message : '') });
  } finally {
    elle = false;
  }
}

function denetle() {
  if (process.platform === 'darwin') return macKontrol();
  if (autoUpdater) autoUpdater.checkForUpdates().catch(() => { elle = false; });
}

function baslat() {
  if (!app.isPackaged) return; // geliştirme ortamında güncelleme yok
  if (process.platform === 'win32') windowsKur();
  setTimeout(denetle, 8000);
  setInterval(denetle, ARALIK);
}

function elleDenetle() {
  if (!app.isPackaged) return mesaj({ type: 'info', message: 'Geliştirme sürümünde güncelleme denetlenmez.' });
  if (bekleyen && autoUpdater) return autoUpdater.quitAndInstall(true, true);
  elle = true;
  denetle();
}

module.exports = { baslat, elleDenetle };
