/* Native Electron actual BlockText component regression fixture; no real backend. */
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const root = path.resolve(process.env.QA_FIXTURE_DIR || 'nativeqa-2426-build');
const evidence = path.resolve(process.env.QA_EVIDENCE || os.tmpdir());
const profile = fs.mkdtempSync(path.join(os.tmpdir(),'anytype-2426-'));
app.setPath('userData',profile);
const delay = ms => new Promise(r=>setTimeout(r,ms));
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.png':'image/png','.wasm':'application/wasm'};
const server = http.createServer((req,res)=>{
 try {
  const url = new URL(req.url,'http://127.0.0.1'); const file = path.resolve(root,'.'+decodeURIComponent(url.pathname));
  if(file===root || !file.startsWith(root+path.sep)) throw Error('outside fixture');
  const buf=fs.readFileSync(file);res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(buf);
 }catch{res.writeHead(404);res.end();}
});
async function run(){
 assert.equal(process.platform,'darwin','native macOS required');
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const win=new BrowserWindow({width:1024,height:768,show:true,webPreferences:{partition:'qa-fixture',nodeIntegration:false,contextIsolation:true,sandbox:true}});
 const wc=win.webContents;
 wc.session.webRequest.onBeforeRequest((details,cb)=>cb({cancel:!details.url.startsWith(origin+'/') && !details.url.startsWith('data:') && !details.url.startsWith('blob:')}));
 wc.setWindowOpenHandler(()=>({action:'deny'}));
 wc.on('will-navigate',(e,url)=>{if(!url.startsWith(origin+'/'))e.preventDefault();});
 wc.on('console-message',(_event,details)=>{if(details.level==='error')console.error('renderer:',details.message);});
 await win.loadURL(origin+'/nativeqa-2426.html');
 await delay(500);
 for(let i=0;i<60;i++){
   if(await wc.executeJavaScript('!!window.qa && document.querySelectorAll(".editable").length===3'))break;
   if(i===59)throw Error('real BlockText components did not render');await delay(200);
 }
 wc.debugger.attach('1.3');
 const cases=await wc.executeJavaScript('({ids:qa.ids,names:qa.names,styles:qa.expectedStyles})');
 const report=[];
 for(let i=0;i<cases.ids.length;i++){
   const id=cases.ids[i];
   const before=await wc.executeJavaScript(`qa.inspect(${JSON.stringify(id)})`);
   assert.equal(before.text,cases.names[i]);
   assert(before.marks.some(m=>m.type===6&&m.param==='red'&&m.range.to===before.text.length));
   await wc.executeJavaScript(`(()=>{const e=document.querySelector('#block-${id} .editable');e.focus();const r=document.createRange();r.selectNodeContents(e);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);})()`);
   await delay(60);
   const send=(type,key,code,text,mods=0)=>wc.debugger.sendCommand('Input.dispatchKeyEvent',{type,key,code,modifiers:mods,...(text?{text,unmodifiedText:text}:{})});
   await send('keyDown','>','Period','>',8);await send('keyUp','>','Period',null,8);
   await send('keyDown',' ','Space',' ');await send('keyUp',' ','Space');
   let after;
   for(let j=0;j<20;j++){
      after=await wc.executeJavaScript(`qa.inspect(${JSON.stringify(id)})`);
      if(after.style===cases.styles[i])break;await delay(100);
   }
   assert.equal(after.style,cases.styles[i]);assert.equal(after.text,before.text);
   assert(after.marks.some(m=>m.type===6&&m.param==='red'&&m.range.from===0&&m.range.to===after.text.length),JSON.stringify({id,before,after}));
   assert(after.parsed.marks.some(m=>m.type===6&&m.param==='red'&&m.range.from===0&&m.range.to===after.text.length),JSON.stringify({id,before,after}));
   report.push({id,before,after});console.log('PASS actual BlockText native keyboard input '+id);
 }
 fs.writeFileSync(path.join(evidence,'native-editor-report.json'),JSON.stringify({platform:process.platform,electron:process.versions.electron,fixture:'actual BlockText component and stores, synthetic gRPC ACK',cases:report,calls:await wc.executeJavaScript('qa.calls')},null,2));
 fs.writeFileSync(path.join(evidence,'native-editor.png'),(await wc.capturePage()).toPNG());
 wc.debugger.detach();win.destroy();
}
const timer=setTimeout(()=>{console.error('native editor timeout');app.exit(1);},120000);
app.whenReady().then(run).then(()=>{clearTimeout(timer);server.close();app.exit(0);},err=>{clearTimeout(timer);console.error(err);server.close();app.exit(1);});
