import {createRequire} from 'node:module';
const base=resolveRepo();
const require=createRequire(base+'/package.json');
const {compileString}=require('sass');
const ts=require('typescript');
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
function resolveRepo(){if(!process.env.ANYTYPE_QA_REPO)throw Error('Set ANYTYPE_QA_REPO to the exact candidate checkout');return process.env.ANYTYPE_QA_REPO;}
const scss=resolve(base,'src/scss');
const paths=['_vars.scss','block/common.scss','component/editor.scss','block/dataview.scss','block/dataview/view/grid.scss','component/header.scss','page/main/set.scss'];
const source=paths.map(p=>`@import 'file://${resolve(scss,p)}';`).join('\n');
const style=compileString(source,{importers:[{findFileUrl(url){if(url.startsWith('~scss/')) return pathToFileURL(resolve(scss,url.slice(6)+'.scss'));if(url.startsWith('file://'))return new URL(url);return null;}}],loadPaths:[scss]});
writeFileSync('compiled.css',style.css);
const js=ts.transpileModule(readFileSync(resolve(base,'src/ts/component/block/dataview/view/gridHeaderPosition.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2017}}).outputText.replace('export const','const');
writeFileSync('geometry.js',js+'\nwindow.getPinnedGridHeaderTop=getPinnedGridHeaderTop;\n');
