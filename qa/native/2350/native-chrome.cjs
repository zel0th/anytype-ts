/* Native Electron regression harness for 66fcb5e. No Anytype account or backend.
 * Run: ANYTYPE_SOURCE=/absolute/checkout path/to/electron /absolute/native-chrome.cjs
 * Requires TypeScript 5.9.3 and Sass 1.77.6 resolved from QA_NODE_MODULES or checkout.
 * Uses actual extracted WindowManager methods, API zoom handler and preload zoom
 * block, plus actual Sass rules; explicitly stubs configuration, PIN, and IPC.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const preflight = process.argv.includes('--preflight');
const { app, BrowserWindow, WebContentsView } = preflight ? {app:{setPath(){}}} : require('electron');
const root = path.resolve(process.env.ANYTYPE_SOURCE || process.cwd());
const deps = process.env.QA_NODE_MODULES || path.join(root,'node_modules');
const ts = require(path.join(deps,'typescript'));
const sass = require(path.join(deps,'sass'));
const read = p => fs.readFileSync(path.join(root,p),'utf8');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'anytype-2350-'));
app.setPath('userData',path.join(temp,'profile'));
const sleep = n => new Promise(r=>setTimeout(r,n));
function methods(file,names) {
  const src=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true);
  const out=[];
  function walk(n){ if(ts.isMethodDeclaration(n)&&names.includes(n.name.getText(src)))out.push(n.getText(src)); ts.forEachChild(n,walk); }
  walk(src); assert.equal(out.length,names.length, names.join(','));
  return 'class {'+out.join('\n')+'}';
}
function evaluate(expr,scope) {
  const js=ts.transpileModule('result = '+expr,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  return vm.runInNewContext(js,scope);
}
const scope = {
  result:null, is:{macos:true,windows:false},
  Api:{hasPinSet:false,isPinChecked:true},
  ConfigManager:{config:{alwaysShowTabs:false}},
  MENU_BAR_HEIGHT:28,TAB_BAR_HEIGHT:52,
  Util:{getActiveView:w=>w.views.find(v=>v.id===w.activeTabId),send(){},sendToAllTabs(){},sendToActiveTab(){}},
};
scope.getMacWindowButtonPosition=evaluate(read('electron/ts/lib/macWindowChrome.ts').replace('export const getMacWindowButtonPosition =','const getMacWindowButtonPosition =').replace(/^/,'(()=>{')+'\nreturn getMacWindowButtonPosition;})()',scope);
const WM=evaluate(methods('electron/ts/window.ts',['getBounds','getTabBarHeight','updateMacWindowButtons','updateTabBarVisibility']),scope);
const manager=new WM();
manager.list=[];
scope.WindowManager=manager;
const Api=evaluate(methods('electron/ts/api.ts',['setZoom']),scope);
const api=new Api(); api.setConfig=()=>{};
const common=read('src/scss/common.scss');
const offset=common.indexOf('\nhtml {', common.indexOf('@import "./theme/dark/common.scss"'));
assert(offset>=0);
const sidebar=read('src/scss/component/sidebar/common.scss');
const native=sidebar.slice(sidebar.indexOf('html.platformMac {'),sidebar.indexOf('html.platformLinux {'));
const css=sass.compileString('$transitionSidebarTime: 0s; $easeDecelerate: ease; '+native+common.slice(offset)).css;
const base='*{box-sizing:border-box}body{margin:0}.header{height:52px;display:flex;align-items:center;justify-content:space-between}.header .side.left{padding:0 12px;height:100%;display:flex;align-items:center;gap:8px}.btn{width:28px;height:28px;display:block;flex-shrink:0;-webkit-app-region:no-drag}.pageFlex{position:relative}.pageMainVoid .wrapper>.side.left{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:8px}.sidebar{position:fixed;left:0;top:0;width:500px}.sidebarPage>.head{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;gap:8px;height:52px}.sidebar:not(.isMinimal) .sidebarPage.pageVault>.head{padding:0 12px}.pageWrapper{padding:0 0 8px 8px}.subPageWrapper.withSidebarLeft{margin-left:180px}';
const dom={
 header:'<div id="header" class="header isCommon"><div class="side left"><button id="target" class="btn">T</button></div></div>',
 void:'<div class="pageFlex"><div class="pageMainVoid"><div class="wrapper"><div class="side left"><button id="target" class="btn">T</button></div></div></div></div>',
 widget:'<div id="sidebarLeft" class="sidebar left"><div id="subPageWrapper" class="subPageWrapper"><div class="sidebarPage"><div class="head"><div class="side left"><button id="target" class="btn">T</button></div></div></div></div></div>',
 widgetExpanded:'<div id="sidebarLeft" class="sidebar left"><div id="subPageWrapper" class="subPageWrapper withSidebarLeft"><div class="sidebarPage"><div class="head"><div class="side left"><button id="target" class="btn">T</button></div></div></div></div></div>',
 expanded:'<div id="header" class="header isCommon withSidebarTotalLeft" style="margin-left:180px"><div class="side left"><button id="target" class="btn">T</button></div></div>',
};
assert(read('src/ts/component/header/index.tsx').includes('id="header"'));
assert(read('src/ts/component/sidebar/left.tsx').includes('id="sidebarLeft"'));
assert(read('src/ts/component/sidebar/left.tsx').includes('id="subPageWrapper"'));
const preloadSource=read('electron/js/preload.cjs');
const start=preloadSource.indexOf('// Native window controls do not participate in page zoom.');
const end=preloadSource.indexOf('const tmpPath', start);
assert(start>=0&&end>start);
const preload=path.join(temp,'preload.cjs');
fs.writeFileSync(preload,"const {webFrame}=require('electron');\n"+preloadSource.slice(start,end));
function html(file,source){const p=path.join(temp,file);fs.writeFileSync(p,source);return p;}
const editor=html('editor.html',`<!doctype html><html class="platformMac isSingleTab"><style>${base}${css}</style><body>${dom.header}</body></html>`);
const tabs=html('tabs.html',`<!doctype html><html><style>${read('dist/css/tabs.css')}</style><body class="platform-darwin"><div class="container"><div id="tabsWrapper"><div id="tabs"><div class="tab" id="target">Tab</div></div></div></div></body></html>`);
const measure=async contents=>{
 for(let n=0;n<40;n++){
  const factor=contents.getZoomFactor();
  const r=await contents.executeJavaScript(`(()=>{const e=document.querySelector('#target'),b=e.getBoundingClientRect();return {x:b.x,center:b.y+b.height/2,z:Number(document.documentElement.style.getPropertyValue('--macos-page-zoom'))}})()`);
  if(Math.abs(r.z-factor)<0.00001)return {x:r.x*factor,center:r.center*factor,z:r.z};
  await sleep(100);
 }
 throw Error('actual preload failed to update zoom CSS variable');
};
async function run(){
 assert.equal(process.platform,'darwin','native macOS Electron required');
 const preferences={preload,contextIsolation:true,sandbox:false,partition:'anytype-qa'};
 const win=new BrowserWindow({width:980,height:680,titleBarStyle:'hiddenInset',trafficLightPosition:{x:12,y:19},webPreferences:preferences});
 win.webContents.session.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!['data:', 'about:', 'file:'].some(prefix=>details.url.startsWith(prefix))}));
 win.views=[]; manager.list.push(win);
 const first=new WebContentsView({webPreferences:preferences});first.id='first';first.data={};
 win.views.push(first);win.activeTabId='first';win.contentView.addChildView(first);
 first.setBounds({x:0,y:0,width:980,height:680});
 await win.loadFile(tabs);await first.webContents.loadFile(editor);
 manager.updateTabBarVisibility(win);
 for(let level=-5;level<=5;level++){
   api.setZoom(win,level);
   for(const name of ['header','void','widget']){
      await first.webContents.executeJavaScript('document.body.innerHTML='+JSON.stringify(dom[name]));
      const r=await measure(first.webContents);
      const actual=win.getWindowButtonPosition();
      assert.equal(actual.x,12);
      assert.equal(actual.y,Math.max(0,Math.round(26*r.z-7)));
      assert(r.x>=83.9,JSON.stringify({name,level,...r,actual}));
      assert(Math.abs(r.center-(actual.y+7))<1,JSON.stringify({name,level,...r,actual}));
      console.log('PASS native-position/renderer',name,level,r,actual);
   }
 }
 api.setZoom(win,-1);
 await first.webContents.executeJavaScript('document.body.innerHTML='+JSON.stringify(dom.expanded));
 assert(Math.abs((await measure(first.webContents)).x-192*(1/1.2))<1);
 await first.webContents.executeJavaScript('document.body.innerHTML='+JSON.stringify(dom.widgetExpanded));
 assert(Math.abs((await measure(first.webContents)).x-196*(1/1.2))<1);

 // Separate strip uses its own real zoom/bounds. Zoom may propagate by origin,
 // so assertions deliberately query the real strip zoom rather than assume 1.
 const second=new WebContentsView({webPreferences:preferences});second.id='second';second.data={};
 win.views.push(second); manager.updateTabBarVisibility(win);
 assert.equal(first.getBounds().y,52);
 win.webContents.setZoomLevel(0);manager.updateMacWindowButtons(win);
 assert.equal(win.getWindowButtonPosition().y,19);
 win.webContents.setZoomLevel(-1);manager.updateMacWindowButtons(win);
 const strip=await measure(win.webContents);
 assert(strip.x>=83.9,JSON.stringify(strip));
 assert.equal(win.getWindowButtonPosition().y,Math.max(0,Math.round(26*strip.z-7)));
 win.views.pop();manager.updateTabBarVisibility(win);
 assert.equal(first.getBounds().y,0);
 assert.equal(win.getWindowButtonPosition().y,Math.max(0,Math.round(26*first.webContents.getZoomFactor()-7)));
 scope.ConfigManager.config.alwaysShowTabs=true;manager.updateTabBarVisibility(win);
 assert.equal(first.getBounds().y,52);
 scope.ConfigManager.config.alwaysShowTabs=false;manager.updateTabBarVisibility(win);
 win.isQuickSearch=true;const old=win.getWindowButtonPosition();first.webContents.setZoomLevel(1);manager.updateMacWindowButtons(win);assert.deepEqual(win.getWindowButtonPosition(),old);win.isQuickSearch=false;
 win.isApproval=true;first.webContents.setZoomLevel(-2);manager.updateMacWindowButtons(win);assert.deepEqual(win.getWindowButtonPosition(),old);win.isApproval=false;
 second.webContents.close();
 win.destroy();
 console.log('PASS #2350 real macOS Electron API + CSS (native button frame inferred from returned position; no full-app screen or physical click verification)');
}
if (preflight) {
 const result=scope.getMacWindowButtonPosition(1/1.2);
 assert.equal(result.x,12);assert.equal(result.y,15);
 assert.equal(typeof manager.updateMacWindowButtons,'function');
 assert.equal(typeof api.setZoom,'function');
 console.log('PASS source extraction and exact stylesheet compilation; native execution not attempted');
 fs.rmSync(temp,{recursive:true,force:true});
 process.exit(0);
}
const timeout=setTimeout(()=>{console.error('TIMEOUT');app.exit(1);},120000);
app.whenReady().then(run).then(()=>{clearTimeout(timeout);app.exit(0);},err=>{console.error(err);clearTimeout(timeout);app.exit(1);});
