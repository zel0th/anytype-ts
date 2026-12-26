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
fs.mkdirSync(evidence,{recursive:true});
const delay = ms => new Promise(r=>setTimeout(r,ms));
const started=Date.now();
let origin='', win, wc, attached=false, navigationStarted=false, stage='startup';
const diagnostic={platform:process.platform,electron:process.versions.electron,chromium:process.versions.chrome,events:[],states:[],checks:[]};
const short=(value,limit=4000)=>String(value??'').slice(0,limit);
// Only synthetic localhost asset paths, origin of denied external requests.
// Do not persist query strings, credentials, data URLs or blob payloads.
const safeURL=raw=>{
 try {
  const u=new URL(String(raw));
  return u.origin===origin ? u.pathname : (u.protocol==='data:'||u.protocol==='blob:'?u.protocol:u.origin);
 }catch{return short(raw,200);}
};
function event(kind,detail={}) {
 const row={ms:Date.now()-started,stage,kind,...detail};
 if(diagnostic.events.length<2000)diagnostic.events.push(row);
 else diagnostic.droppedEvents=(diagnostic.droppedEvents||0)+1;
}
function bounded(promise,ms,label) {
 let timer;
 return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+' timed out')),ms);})]).finally(()=>clearTimeout(timer));
}
function consoleDetails(args) {
 // Electron modern event exposes fields on the first argument; legacy
 // positional signature is (event, level:number, message, line, sourceId).
 const e=args[0], second=args[1];
 if(e&&e.message!==undefined)return {level:e.level,message:e.message,lineNumber:e.lineNumber,sourceId:e.sourceId};
 if(second&&typeof second==='object')return second;
 return {level:second,message:args[2],lineNumber:args[3],sourceId:args[4]};
}
function writeDiagnostics() {
 try {fs.writeFileSync(path.join(evidence,'native-editor-diagnostics.json'),JSON.stringify(diagnostic,null,2));}
 catch(err){console.error('Writing diagnostics failed:',short(err));}
}
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.png':'image/png','.wasm':'application/wasm'};
const server = http.createServer((req,res)=>{
 let pathname='';
 try {
  const url = new URL(req.url,'http://127.0.0.1');pathname=url.pathname;
  const file = path.resolve(root,'.'+decodeURIComponent(pathname));
  if(file===root || !file.startsWith(root+path.sep)) throw Error('outside fixture');
  const buf=fs.readFileSync(file);
  event('http-asset',{path:pathname,status:200,bytes:buf.length,type:mime[path.extname(file)]||'application/octet-stream'});
  res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});res.end(buf);
 }catch(err){event('http-asset',{path:short(pathname,300),status:404,error:short(err?.code||err?.message,150)});res.writeHead(404);res.end();}
});
async function snapshot() {
 return bounded(wc.executeJavaScript(`(()=>({
   readyState:document.readyState, qa:!!window.qa,
   editables:document.querySelectorAll('.editable').length,
   editableIds:[...document.querySelectorAll('.editable')].slice(0,12).map(e=>e.closest('.block')?.id||null),
   rootHTML:document.getElementById('root')?.innerHTML.slice(0,800)||'',
   bodyText:document.body?.innerText.slice(0,800)||'',
   scripts:[...document.scripts].map(s=>({src:s.src,type:s.type})).slice(0,20),
   resources:performance.getEntriesByType('resource').slice(0,60).map(r=>({name:r.name,initiatorType:r.initiatorType,duration:Math.round(r.duration),transferSize:r.transferSize,responseStatus:r.responseStatus})),
   userAgent:navigator.userAgent
 }))()`),3500,'renderer DOM snapshot');
}
async function recordState(reason) {
 try {
  const state=await snapshot();
  state.scripts=state.scripts.map(s=>({...s,src:safeURL(s.src)}));
  state.resources=state.resources.map(r=>({...r,name:safeURL(r.name)}));
  diagnostic.states.push({reason,ms:Date.now()-started,...state});
  console.log('native editor state',reason,JSON.stringify({readyState:state.readyState,qa:state.qa,editables:state.editables,editableIds:state.editableIds,bodyText:state.bodyText}));
  return state;
 }catch(err){event('dom-snapshot-error',{reason,error:short(err)});throw err;}
}
async function saveScreenshot(name) {
 try {
  const shot=await bounded(wc.capturePage(),4000,name);
  const bytes=shot.toPNG();
  if(!bytes.length){event('screenshot-empty',{name});return false;}
  fs.writeFileSync(path.join(evidence,name),bytes);
  return true;
 }catch(err){event('screenshot-error',{name,error:short(err)});return false;}
}
function ensureDebugger() {
 // Electron's debugger attachment/Runtime commands may stall on the
 // uninitialised about:blank renderer. Never attach before real navigation.
 if(!wc.debugger.isAttached()){wc.debugger.attach('1.3');attached=true;}
 event('cdp-attached');
}
async function auxiliaryDiagnostics() {
 // These domains are diagnostic only. They are called AFTER the real
 // navigation/readiness/keyboard assertions (or after a confirmed failure
 // and DOM/screenshot capture) so a stuck domain cannot gate native input.
 if(!navigationStarted||!wc||wc.isDestroyed())return;
 try{ensureDebugger();}
 catch(err){event('aux-cdp-attach-error',{error:short(err)});return;}
 const domains=['Runtime.enable','Log.enable','Network.enable'];
 await Promise.all(domains.map(async domain=>{
  try{
   await bounded(Promise.resolve().then(()=>wc.debugger.sendCommand(domain)),2000,domain);
   event('aux-cdp-domain',{domain,status:'enabled'});
  }catch(err){
   event('aux-cdp-domain',{domain,status:'unavailable',error:short(err)});
   console.error('Optional CDP diagnostic:',domain,short(err));
  }
 }));
}
async function captureFailure(err) {
 diagnostic.failure={stage,message:short(err?.message||err),stack:short(err?.stack)};
 if(wc&&!wc.isDestroyed()) {
  try {await recordState('failure');}catch{}
  await saveScreenshot('native-editor-failure.png');
 }
 writeDiagnostics();
 // A prior failure remains the failure; capture cannot replace it, and
 // an unavailable auxiliary CDP domain cannot affect navigation or keys.
 await auxiliaryDiagnostics();
 writeDiagnostics();
}
async function run(){
 assert.equal(process.platform,'darwin','native macOS required');
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 origin='http://127.0.0.1:'+server.address().port;
 win=new BrowserWindow({width:1024,height:768,show:true,webPreferences:{partition:'qa-fixture',nodeIntegration:false,contextIsolation:true,sandbox:true}});
 wc=win.webContents;
 wc.session.webRequest.onBeforeRequest((details,cb)=>{
  const cancel=!details.url.startsWith(origin+'/') && !details.url.startsWith('data:') && !details.url.startsWith('blob:');
  if(cancel)event('blocked-network',{url:safeURL(details.url),resourceType:details.resourceType});
  cb({cancel});
 });
 wc.session.webRequest.onCompleted(details=>event('request-completed',{url:safeURL(details.url),status:details.statusCode,resourceType:details.resourceType}));
 wc.session.webRequest.onErrorOccurred(details=>event('request-error',{url:safeURL(details.url),error:short(details.error,300),resourceType:details.resourceType}));
 wc.setWindowOpenHandler(()=>({action:'deny'}));
 wc.on('will-navigate',(e,url)=>{if(!url.startsWith(origin+'/'))e.preventDefault();});
 wc.on('console-message',(...args)=>{
  const d=consoleDetails(args);
  const row={level:d.level,message:short(d.message),line:d.lineNumber,source:safeURL(d.sourceId||'')};
  event('renderer-console',row);
  if(d.level==='error'||d.level==='warning'||d.level===2||d.level===3)console.error('renderer:',JSON.stringify(row));
 });
 wc.on('did-fail-load',(_e,code,description,url,isMainFrame)=>{event('did-fail-load',{code,description:short(description),url:safeURL(url),isMainFrame});console.error('did-fail-load',code,description,safeURL(url),isMainFrame);});
 wc.on('did-finish-load',()=>event('did-finish-load'));
 wc.on('render-process-gone',(_e,details)=>{event('render-process-gone',{reason:details.reason,exitCode:details.exitCode});console.error('renderer gone',details.reason,details.exitCode);});
 wc.on('unresponsive',()=>event('renderer-unresponsive'));
 // Event listeners are installed before navigation, but CDP is deliberately
 // not attached here. Electron console-message, did-fail-load, HTTP and
 // webRequest hooks capture startup failures without blocking the renderer.
 wc.debugger.on('detach',(_e,reason)=>event('cdp-detach',{reason}));
 wc.debugger.on('message',(_e,method,p)=>{
  if(method==='Runtime.exceptionThrown'){
   const d=p.exceptionDetails||{};
   const row={text:short(d.text),description:short(d.exception?.description),url:safeURL(d.url||''),line:d.lineNumber,column:d.columnNumber};
   event('runtime-exception',row);console.error('Runtime.exceptionThrown',JSON.stringify(row));
  }else if(method==='Runtime.consoleAPICalled'){
   const row={type:p.type,arguments:(p.args||[]).slice(0,12).map(a=>short(a.value??a.description,1000))};
   event('runtime-console',row);
  }else if(method==='Log.entryAdded'){
   const e=p.entry||{};event('cdp-log',{source:e.source,level:e.level,text:short(e.text),url:safeURL(e.url||'')});
  }else if(method==='Network.responseReceived'){
   event('cdp-response',{url:safeURL(p.response?.url),status:p.response?.status,mimeType:p.response?.mimeType,type:p.type});
  }else if(method==='Network.loadingFailed'){
   event('cdp-load-failed',{requestId:p.requestId,type:p.type,error:short(p.errorText),blockedReason:p.blockedReason,canceled:p.canceled});
  }else if(method==='Network.requestWillBeSent'){
   event('cdp-request',{requestId:p.requestId,url:safeURL(p.request?.url),type:p.type});
  }
 });
 stage='navigation';
 navigationStarted=true;
 event('navigation-start',{url:'/nativeqa-2426.html'});
 await bounded(win.loadURL(origin+'/nativeqa-2426.html'),30000,'fixture navigation');
 stage='readiness';
 // The built main JS is ~22 MB uncompressed; allow bounded cold startup on
 // a hosted macOS runner. Never replace the exact real BlockText predicate.
 const deadline=Date.now()+30000;
 let ready=false,lastStatus='';
 while(Date.now()<deadline){
  try {
   const state=await recordState('readiness');
   const status=JSON.stringify([state.readyState,state.qa,state.editables]);
   if(state.qa&&state.editables===3){ready=true;break;}
   if(status!==lastStatus){lastStatus=status;writeDiagnostics();}
  }catch(err){
   console.error('Transient readiness probe:',short(err));
   if(!wc||wc.isDestroyed())throw err;
  }
  await delay(500);
 }
 assert(ready,'real BlockText components did not render');
 stage='native-keyboard';
 // The actual DOM is ready. Only now attach the required native keyboard
 // debugger. Runtime/Log/Network enable calls are not sent ahead of keys.
 ensureDebugger();
 const evaluate=script=>bounded(wc.executeJavaScript(script),7000,'required editor evaluation');
 const cases=await evaluate('({ids:qa.ids,names:qa.names,styles:qa.expectedStyles})');
 const report=[];
 for(let i=0;i<cases.ids.length;i++){
   const id=cases.ids[i];
   const before=await evaluate(`qa.inspect(${JSON.stringify(id)})`);
   assert.equal(before.text,cases.names[i]);
   assert(before.marks.some(m=>m.type===6&&m.param==='red'&&m.range.to===before.text.length));
   await evaluate(`(()=>{const e=document.querySelector('#block-${id} .editable');e.focus();const r=document.createRange();r.selectNodeContents(e);r.collapse(true);const s=getSelection();s.removeAllRanges();s.addRange(r);})()`);
   await delay(60);
   const send=(type,key,code,text,mods=0)=>bounded(wc.debugger.sendCommand('Input.dispatchKeyEvent',{type,key,code,modifiers:mods,...(text?{text,unmodifiedText:text}:{})}),7000,'required native key '+type+' '+code);
   await send('keyDown','>','Period','>',8);await send('keyUp','>','Period',null,8);
   await send('keyDown',' ','Space',' ');await send('keyUp',' ','Space');
   let after;
   for(let j=0;j<20;j++){
      after=await evaluate(`qa.inspect(${JSON.stringify(id)})`);
      if(after.style===cases.styles[i])break;await delay(100);
   }
   diagnostic.lastAttempt={id,before,after};
   assert.equal(after.style,cases.styles[i]);assert.equal(after.text,before.text);
   assert(after.marks.some(m=>m.type===6&&m.param==='red'&&m.range.from===0&&m.range.to===after.text.length),JSON.stringify({id,before,after}));
   assert(after.parsed.marks.some(m=>m.type===6&&m.param==='red'&&m.range.from===0&&m.range.to===after.text.length),JSON.stringify({id,before,after}));
   report.push({id,before,after});diagnostic.checks.push({id,before,after});console.log('PASS actual BlockText native keyboard input '+id);
 }
 stage='report';
 fs.writeFileSync(path.join(evidence,'native-editor-report.json'),JSON.stringify({platform:process.platform,electron:process.versions.electron,fixture:'actual BlockText component and stores, synthetic gRPC ACK',cases:report,calls:await evaluate('qa.calls')},null,2));
 stage='optional-diagnostics';
 await saveScreenshot('native-editor.png');
 writeDiagnostics();
 await auxiliaryDiagnostics();
 writeDiagnostics();
}
function close(){
 // Cleanup/optional diagnostics must not turn a verified native pass into
 // a hung process, including a renderer that died after the assertions.
 try{if(wc&&!wc.isDestroyed()&&attached&&wc.debugger.isAttached())wc.debugger.detach();}
 catch(err){event('cleanup-error',{target:'debugger',error:short(err)});}
 try{if(win&&!win.isDestroyed())win.destroy();}
 catch(err){event('cleanup-error',{target:'window',error:short(err)});}
 try{server.close();}
 catch(err){event('cleanup-error',{target:'server',error:short(err)});}
 writeDiagnostics();
}
const timer=setTimeout(()=>{diagnostic.failure={stage,message:'native editor global timeout'};writeDiagnostics();console.error('native editor timeout');app.exit(1);},120000);
app.whenReady().then(run).then(()=>{clearTimeout(timer);close();app.exit(0);},async err=>{
 console.error(err);
 await captureFailure(err);clearTimeout(timer);close();app.exit(1);
});
