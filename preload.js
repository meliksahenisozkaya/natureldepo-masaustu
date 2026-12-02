// Sayfadaki "Güncellemeyi kur" düğmesinin uygulamaya haber verebilmesi için
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('stokAnalizUygulama', {
  guncellemeyiKur: () => ipcRenderer.send('guncelleme-kur')
});
