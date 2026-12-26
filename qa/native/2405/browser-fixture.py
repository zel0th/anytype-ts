from pathlib import Path
from playwright.sync_api import sync_playwright
import json, os, sys, tempfile, subprocess, socket, contextlib, urllib.request
from time import time
HERE=Path(__file__).parent
css=(HERE/'compiled.css').read_text()
helper=(HERE/'geometry.js').read_text()
buttons=''.join(f'<button id="act{i}">{label}</button>' for i,label in enumerate(['Grid','List','Filter','Sort','New']))
chips=''.join(f'<button class="filterItem isActive" style="min-width:145px">Filter property {i}</button>' for i in range(80))
rows=''.join(f'<div class="fixtureRow"><button>Record {i}</button></div>' for i in range(60))
# The production Sass above governs the header, block, toolbar, chips, and grid header.
# Only shell dimensions, fixture rows and page scrolling are supplied here.
shell='''*{box-sizing:border-box} body{margin:0;font:14px Arial,sans-serif;} #page{position:absolute;top:24px;left:8px;right:8px;bottom:8px;overflow-x:hidden;overflow-y:auto;scrollbar-gutter:stable;} .fixtureTitle{height:240px;padding:20px;} .fixtureRow{height:44px;background:var(--color-bg-primary);border-bottom:1px solid #ccc;padding:8px;} #scroll{width:calc(100% + 80px);margin-left:-40px;} #scrollWrap{width:1800px;} #rowHead{height:36px;} #rowHeadClone{height:36px;} input{width:100px;} button{font:inherit;} .editorWrapper.isSet,.editorWrapper.isCollection,.editorWrapper.isType{padding-bottom:350px;}'''
html=f'''<!doctype html><html><head><style>{css}\n{shell}</style></head><body><div id="page" class="page isFull pageMainSet"><div id="header" class="header isCommon"><span>Page header</span></div><div class="editorWrapper isSet"><div class="blocks wrapper"><div class="fixtureTitle">A long collection</div><div class="block blockDataview"><div class="wrapContent"><div class="selectionTarget"><div class="dropTarget"><div class="focusable"><div class="dataviewToolbar"><div class="hoverArea"><div id="dataviewControls" class="dataviewControls viewGrid"><div class="sides"><div class="side left"><div class="views">{buttons}</div></div><div class="side right"><input id="search" aria-label="Search"></div></div></div><div class="dataviewControls dataviewSelection" id="dataviewSelection" style="display:none"><div class="sides"><div class="side left">3 selected</div><div class="side right"><button id="selectionAction">Deselect all</button></div></div></div></div><div id="dataviewFilters" class="dataviewFilters"><div class="sides"><div class="side left">{chips}</div><div class="side right"><button>Clear all</button></div></div></div></div><div class="dragOverlay" style="display:none"></div><div class="content"><div id="gridNode" class="wrap"><div id="scroll" class="scroll"><div id="scrollWrap" class="scrollWrap"><div class="viewContent viewGrid"><div id="rowHead" class="rowHead"><button>Column name</button></div>{rows}</div></div></div></div></div></div></div></div></div></div></div></div></body><script>{helper}
let row=document.querySelector('#rowHead'),toolbar=document.querySelector('.dataviewToolbar'),header=document.querySelector('#header'),grid=document.querySelector('#gridNode'),scroller=document.querySelector('#scroll'),page=document.querySelector('#page');
// Exercise the real geometry helper with the same measurements and fixed row
// positioning used in ViewGrid. This is intentionally a layout fixture, not an
// Electron/React application simulation.
function updateGrid(){{
 const rect=toolbar.getBoundingClientRect(),hr=header.getBoundingClientRect(),r=row.getBoundingClientRect(),sx=scroller.scrollLeft;
 const geometry=getComputedStyle(toolbar).position==='sticky'?{{pageHeaderBottom:hr.bottom,toolbarTop:rect.top,toolbarBottom:rect.bottom,gridBottom:grid.getBoundingClientRect().bottom,rowHeight:row.offsetHeight}}:undefined;
 const pinned=window.getPinnedGridHeaderTop(r.top,52,geometry);
 let clone=document.querySelector('#rowHeadClone');
 if(pinned===null){{clone?.remove();row.classList.remove('fixed');return;}}
 if(!clone){{clone=document.createElement('div');clone.id='rowHeadClone';clone.innerHTML='<button>Column name</button>';grid.appendChild(clone);}}
 Object.assign(clone.style,{{left:(r.left+sx)+'px',top:pinned+'px',width:(row.offsetWidth+2)+'px',transform:`translate3d(${{-sx}}px,0px,0px)`}});row.classList.add('fixed');
}}
page.addEventListener('scroll',updateGrid);scroller.addEventListener('scroll',updateGrid);new ResizeObserver(updateGrid).observe(toolbar);window.addEventListener('resize',updateGrid);
window.snapshot=()=>{{let t=toolbar.getBoundingClientRect(),h=header.getBoundingClientRect(),c=document.querySelector('#rowHeadClone')?.getBoundingClientRect();return {{toolbarTop:t.top,toolbarBottom:t.bottom,toolbarHeight:t.height,toolbarLeft:t.left,headerBottom:h.bottom,cloneTop:c?.top??null,cloneBottom:c?.bottom??null,cloneLeft:c?.left??null,rowTop:row.getBoundingClientRect().top,position:getComputedStyle(toolbar).position,display:getComputedStyle(toolbar).display,scrollTop:page.scrollTop,chipHeight:document.querySelector('.dataviewFilters').clientHeight,chipScrollHeight:document.querySelector('.dataviewFilters').scrollHeight,gridBottom:grid.getBoundingClientRect().bottom,background:getComputedStyle(toolbar).backgroundColor}};}};
</script></html>'''
(HERE/'fixture.html').write_text(html)
report=[]
def check(name,condition,data):
    report.append({'test':name,'passed':bool(condition),'data':data})
    if not condition: raise AssertionError(f'{name}: {data}')
@contextlib.contextmanager
def session(pw):
    if not os.environ.get('ELECTRON_EXE'):
        browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXE','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
        try:
            yield browser.new_page(viewport={'width':1140,'height':750}), {'runtime':'standalone Chromium','version':browser.version}
        finally:
            browser.close()
        return
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port=sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix='anytype-2405-native-') as tmp:
        env={**os.environ,'ANYTYPE_QA_USER_DATA':tmp}
        with (HERE/'electron.log').open('w') as log:
            process=subprocess.Popen([os.environ['ELECTRON_EXE'],str(HERE/'electron-main.cjs'),f'--remote-debugging-port={port}','--remote-debugging-address=127.0.0.1'],env=env,stdout=log,stderr=subprocess.STDOUT)
            try:
                from time import sleep, monotonic
                endpoint=f'http://127.0.0.1:{port}'
                deadline=monotonic()+45
                while monotonic()<deadline:
                    if process.poll() is not None: raise RuntimeError(f'Electron exited {process.returncode}; see electron.log')
                    try:
                        with urllib.request.urlopen(endpoint+'/json/list',timeout=1) as response:
                            if any(t.get('type')=='page' for t in json.load(response)):break
                    except OSError: pass
                    sleep(.2)
                else: raise RuntimeError('Electron CDP window not ready within 45 seconds')
                browser=pw.chromium.connect_over_cdp(endpoint,timeout=10000)
                page=browser.contexts[0].pages[0]
                # The actual native Electron BrowserWindow is 1140x750; viewport
                # override allows the exact same geometry cases on all hosts.
                page.set_viewport_size({'width':1140,'height':750})
                yield page, {'runtime':'native Electron BrowserWindow','version':browser.version, 'platform':sys.platform, 'userAgent':page.evaluate('navigator.userAgent')}
            finally:
                process.terminate()
                try: process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(timeout=10)

with sync_playwright() as pw, session(pw) as (page, runtime):
    page.set_content(html)
    near=lambda a,b:a is not None and b is not None and abs(a-b)<1.1
    def snap():
        page.evaluate('updateGrid()');return page.evaluate('snapshot()')
    def scroll(y):
        page.evaluate('(y)=>document.querySelector("#page").scrollTop=y',y)
        return snap()
    initial=snap();check('Normal flow before scroll',initial['toolbarTop']>initial['headerBottom'] and initial['cloneTop'] is None,initial)
    for scope in ['isSet','isCollection']:
        page.locator('.editorWrapper').evaluate('(el,cls)=>el.className="editorWrapper "+cls',scope)
        for view in ['viewGrid','viewList','viewBoard','viewGallery','viewCalendar','viewGraph','viewTimeline']:
            page.locator('#dataviewControls').evaluate('(el,cls)=>el.className="dataviewControls "+cls',view)
            result=scroll(800)
            check(f'{scope} {view}: toolbar pinned',near(result['toolbarTop'],result['headerBottom']) and result['position']=='sticky',result)
            if view=='viewGrid': check(f'{scope}: grid clone below expanded toolbar',near(result['cloneTop'],result['toolbarBottom']),result)
    page.locator('#dataviewControls').evaluate('(el)=>el.className="dataviewControls viewGrid"')
    big=snap();check('Wrapped chips constrained and remain scrollable',big['chipHeight']<=750*.35+1 and big['chipScrollHeight']>big['chipHeight'],big)
    page.locator('.dataviewFilters').evaluate('(el)=>el.style.display="none"')
    small=snap();check('Collapsed chips move the grid clone without page scroll',small['toolbarHeight']<big['toolbarHeight'] and near(small['cloneTop'],small['toolbarBottom']),small)
    page.locator('.dataviewFilters').evaluate('(el)=>el.style.display=""')
    restored=snap();check('Restored chips move clone back immediately',near(restored['cloneTop'],restored['toolbarBottom']) and restored['toolbarHeight']>small['toolbarHeight'],restored)
    page.locator('.dataviewFilters').evaluate('(el)=>el.scrollTop=el.scrollHeight')
    final_chip=page.locator('.filterItem').last
    check('Last wrapped filter chip is reachable through its own scroll region',final_chip.evaluate('(el)=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el}'),snap())
    page.locator('#dataviewControls').evaluate('(el)=>el.style.display="none"')
    page.locator('#dataviewSelection').evaluate('(el)=>el.style.display="block"')
    selected=snap();check('Multi-select bar stays pinned and clone remains below it',near(selected['toolbarTop'],selected['headerBottom']) and near(selected['cloneTop'],selected['toolbarBottom']) and page.locator('#selectionAction').evaluate('(el)=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el}'),selected)
    page.locator('#dataviewControls').evaluate('(el)=>el.style.display="block"')
    page.locator('#dataviewSelection').evaluate('(el)=>el.style.display="none"')
    page.locator('.dataviewFilters').evaluate('(el)=>el.scrollTop=0')
    page.locator('#page').evaluate('(el)=>el.style.left="395px"')
    narrow=snap();check('Narrow sidebar width keeps toolbar and clone aligned',near(narrow['toolbarTop'],narrow['headerBottom']) and near(narrow['cloneTop'],narrow['toolbarBottom']),narrow)
    page.locator('#page').evaluate('(el)=>el.style.left="8px"')
    before=snap();page.locator('#scroll').evaluate('(el)=>el.scrollLeft=500');after=snap()
    check('Horizontal scroll does not move toolbar',near(before['toolbarLeft'],after['toolbarLeft']) and abs(before['cloneLeft']-after['cloneLeft'])>100,{'before':before,'after':after})
    page.locator('#search').focus();page.keyboard.type('sample query');check('Pinned search receives keyboard input',page.locator('#search').input_value()=='sample query' and page.locator('#search').evaluate('(el)=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el}'),snap())
    page.locator('#act4').click();check('Pinned New button remains hit-testable',page.locator('#act4').evaluate('(el)=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el}'),snap())
    page.evaluate('document.documentElement.style.setProperty("--color-bg-primary","#171717")');check('Dark theme background follows variable',snap()['background']=='rgb(23, 23, 23)',snap())
    for target,change,undo in [('#page','el.classList.replace("isFull","isPopup")','el.classList.replace("isPopup","isFull")'),('.blockDataview','el.classList.add("isInline")','el.classList.remove("isInline")'),('.editorWrapper','el.className="editorWrapper isType"','el.className="editorWrapper isCollection"'),('html','el.classList.add("printMedia")','el.classList.remove("printMedia")')]:
        page.locator(target).evaluate(f'(el)=>{{{change}}}')
        off=snap();check(f'Outside full-page sets/collections: {change}, no sticky box',off['position']!='sticky' and off['display']=='contents',off)
        page.locator(target).evaluate(f'(el)=>{{{undo}}}')
    page.set_viewport_size({'width':1140,'height':320});off=snap();check('Short viewport retains scroll-away toolbar',off['position']!='sticky' and off['display']=='contents',off)
    page.set_viewport_size({'width':1140,'height':750});scroll(500)
    # Extra content after the dataview represents the existing bottom padding.
    page.locator('.editorWrapper').evaluate('(el)=>el.style.paddingBottom="1200px"')
    bottom=scroll(100000);check('Clone is released after scrolling beyond its grid',bottom['cloneTop'] is None and bottom['gridBottom']<bottom['headerBottom'],bottom)
(HERE/'browser-report.json').write_text(json.dumps({'runtime':runtime,'checks':report},indent=2))
print(f"{runtime['runtime']} fixture: {len(report)}/{len(report)} passed")
