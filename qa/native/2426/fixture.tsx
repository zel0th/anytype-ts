import './.storybook/mocks/electron';
import './src/scss/common.scss';
import "./src/ts/app";
import React from 'react';
import { createRoot } from 'react-dom/client';
import { observer } from 'mobx-react-lite';
import * as I from 'Interface';
import * as M from 'Model';
import * as S from 'Store';
import { dispatcher } from 'Lib/api/dispatcher';
import BlockText from 'Component/block/text';
import * as U from 'Lib/util';
import Mark from 'Lib/mark';

// The only mocked boundary is the upstream Storybook Electron shim plus the
// middleware acknowledgement. Store, Editable, key handlers, mark parser and
// style conversion are actual candidate sources. No helper, network or account.
const noop=()=>{};
const rootId='qa-fixture';
const ids=['qa-h1','qa-h2','qa-h3'];
const styles=[I.TextStyle.Header1,I.TextStyle.Header2,I.TextStyle.Header3];
const expectedStyles=[I.TextStyle.ToggleHeader1,I.TextStyle.ToggleHeader2,I.TextStyle.ToggleHeader3];
const names=['abcdefg','Абвгдеж','é漢字abcd'];
const blocks=ids.map((id,i)=>new M.Block({id,type:I.BlockType.Text,childrenIds:[],fields:{},content:{text:names[i],marks:[{type:I.MarkType.Color,param:'red',range:{from:0,to:names[i].length}}],style:styles[i],checked:false,color:'',iconEmoji:'',iconImage:''}}));
S.Block.set(rootId,blocks);
const calls:any[]=[];
dispatcher.request=((method:string,msg:any,cb?:Function)=>{
  if(method==='BlockTextSetText'||method==='BlockListTurnInto') calls.push(JSON.parse(JSON.stringify({method,msg})));
  if(method==='BlockListTurnInto') for(const id of msg.blockIds) S.Block.updateContent(rootId,id,{style:msg.style});
  cb?.({error:{code:0}});
}) as any;
const Fixture=observer(()=> <div id="page" className="pageMainEdit"><div className="editorWrapper"><div className="blocks" style={{padding:40,maxWidth:800}}>{ids.map(id=>{
  const block=S.Block.getLeaf(rootId,id);
  return <div key={id} id={`block-${id}`} className={`block ${U.Data.blockClass(block)} align0`}><div className="wrapContent"><BlockText rootId={rootId} block={block} onKeyDown={noop} onKeyUp={noop} onToggle={noop} renderLinks={noop} renderObjects={noop} renderMentions={noop} renderEmoji={noop}/></div></div>;
})}</div></div></div>);
createRoot(document.getElementById('root')!).render(<Fixture/>);
const marksOf=(id:string)=>JSON.parse(JSON.stringify(S.Block.getLeaf(rootId,id).content.marks));
(window as any).qa={ids,names,expectedStyles,calls,inspect:(id:string)=>{
  const block=S.Block.getLeaf(rootId,id);
  const el=document.querySelector(`#block-${id} .editable`) as HTMLElement;
  return {style:block.content.style,text:block.content.text,marks:marksOf(id),dom:el?.innerHTML,parsed:el?Mark.fromHtml(el.innerHTML):null};
}};
