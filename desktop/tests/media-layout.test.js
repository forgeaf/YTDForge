"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const markup=fs.readFileSync(path.join(__dirname,"../public/index.html"),"utf8");
test("Media Tools has exactly two balanced columns and right-aligned output/activity controls",()=>{
  const start=markup.indexOf('<dialog id="mediaDialog"'),end=markup.indexOf("</dialog>",start);
  assert.ok(start>=0&&end>start);
  const source=markup.slice(start,end+9),stack=[],ids=new Map(),columns=[];
  const voidTags=new Set(["input","br","hr","img","meta","link","area","col","base","embed","param","source","track","wbr"]);
  for(const match of source.matchAll(/<(\/?)([a-z][a-z0-9-]*)([^<>]*)>/gi)){
    const [,close,tag,attrs]=match;
    if(close){const last=stack.pop();assert.equal(last?.tag,tag,"unbalanced closing tag: "+match[0]);continue;}
    const id=attrs.match(/\bid="([^"]+)"/)?.[1],cls=attrs.match(/\bclass="([^"]+)"/)?.[1]||"";
    if(id){assert.ok(!ids.has(id),"duplicate id "+id);ids.set(id,stack.map(x=>x.cls));}
    if(stack.at(-1)?.cls==="media-layout")columns.push({tag,cls});
    if(!voidTags.has(tag))stack.push({tag,cls});
  }
  assert.equal(stack.length,0,"unclosed overlay markup");
  assert.deepEqual(columns,[{tag:"section",cls:"media-section media-source"},{tag:"section",cls:"media-section media-processing"}]);
  for(const id of ["mediaDir","mediaFiles","mediaSelected","mediaLoadOrder","mediaInspect"])assert.ok(ids.get(id)?.includes("media-section media-source"),id+" should be in left column");
  for(const id of ["mediaOperation","mediaFormat","mediaResolution","mediaJoinMode","mediaName","mediaOutput","mediaRun","mediaStop","mediaJobs","mediaResultActions","mediaResultPath","mediaLog"])assert.ok(ids.get(id)?.includes("media-section media-processing"),id+" should be in right column");
});
