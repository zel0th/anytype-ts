const {app, BrowserWindow} = require('electron');
const {join} = require('node:path');
const {mkdirSync} = require('node:fs');
const path = process.env.ANYTYPE_QA_USER_DATA;
if (!path) throw new Error('Temporary user data path missing');
app.setPath('userData', path);
mkdirSync(join(path, 'session'), {recursive:true});
app.setPath('sessionData', join(path, 'session'));
app.commandLine.appendSwitch('disable-background-networking');
app.whenReady().then(async () => {
    const win = new BrowserWindow({
        width:1140, height:750, useContentSize:true, show:true,
        webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}
    });
    win.webContents.session.webRequest.onBeforeRequest((details, callback) => {
        callback({cancel:!['data:', 'about:', 'file:'].some(prefix => details.url.startsWith(prefix))});
    });
    await win.loadURL('about:blank');
});
app.on('window-all-closed', () => app.quit());
