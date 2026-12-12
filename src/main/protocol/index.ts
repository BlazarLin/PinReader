import { protocol } from 'electron';
import { realpathSync, statSync } from 'fs';
import { readFile } from 'fs/promises';
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'path';
import { IMAGE_EXTENSIONS } from '@shared/types';
import type { WorkbenchDatabase } from '../db';

export const LOCAL_DOC_SCHEME = 'local-doc';

const IMAGE_EXT_SET = new Set<string>(IMAGE_EXTENSIONS);
const MAX_PARENT_TRAVERSAL_DEPTH = 6;

function isImageFilePath(filePath: string): boolean {
  return IMAGE_EXT_SET.has(extname(filePath).toLowerCase());
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.markdown': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

export const HTML_BRIDGE_SCRIPT_MARKER = 'data-docworkbench-bridge="1"';

export interface LocalDocResolutionSuccess {
  ok: true;
  status: 200;
  docId: string;
  filePath: string;
  mimeType: string;
  fileSize: number;
}

export interface LocalDocResolutionError {
  ok: false;
  status: 400 | 403 | 404;
  error: string;
}

export type LocalDocResolution = LocalDocResolutionSuccess | LocalDocResolutionError;

export function getMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? 'application/octet-stream';
}

/**
 * Builds a canonical local-doc://<docId>/<encodedRelPath> URL.
 */
export function buildLocalDocUrl(docId: string, relPath: string): string {
  const normalizedSegments = relPath
    .split(/[\\/]+/)
    .filter((seg) => seg.length > 0 && seg !== '.')
    .map((seg) => encodeURIComponent(seg));
  const encodedPath = normalizedSegments.join('/');
  return `${LOCAL_DOC_SCHEME}://${encodeURIComponent(docId)}/${encodedPath}`;
}

function isPathInsideRoot(rootDir: string, candidatePath: string): boolean {
  const rel = relative(rootDir, candidatePath);
  if (rel === '') return true;
  if (rel === '..' || rel.startsWith(`..${sep}`) || rel.startsWith('../')) {
    return false;
  }
  return !isAbsolute(rel);
}

function resolveInsideRoot(
  docId: string,
  rootDirPath: string,
  relPath: string,
  requireImage: boolean
): LocalDocResolution {
  const rootDir = resolve(rootDirPath);
  const resolvedTarget = resolve(rootDir, relPath);

  if (!isPathInsideRoot(rootDir, resolvedTarget)) {
    return { ok: false, status: 403, error: 'Path traversal outside document directory is forbidden.' };
  }

  if (requireImage && !isImageFilePath(resolvedTarget)) {
    return { ok: false, status: 403, error: 'Only image files are allowed for this resource path.' };
  }

  let stat;
  try {
    stat = statSync(resolvedTarget);
  } catch {
    return { ok: false, status: 404, error: 'Requested file does not exist.' };
  }

  if (!stat.isFile()) {
    return { ok: false, status: 404, error: 'Requested resource is not a file.' };
  }

  // Re-verify after resolving symlinks so symlinks cannot escape the document directory.
  try {
    const realRoot = realpathSync(rootDir);
    const realTarget = realpathSync(resolvedTarget);
    if (!isPathInsideRoot(realRoot, realTarget)) {
      return { ok: false, status: 403, error: 'Symlink target outside document directory is forbidden.' };
    }
    if (requireImage && !isImageFilePath(realTarget)) {
      return { ok: false, status: 403, error: 'Symlink target must be an image file.' };
    }
  } catch {
    return { ok: false, status: 404, error: 'Requested file cannot be accessed.' };
  }

  return {
    ok: true,
    status: 200,
    docId,
    filePath: resolvedTarget,
    mimeType: getMimeType(resolvedTarget),
    fileSize: stat.size
  };
}

function resolveParentImageFromBase(
  docId: string,
  baseDirPath: string,
  upDepth: number,
  subRelPath: string
): LocalDocResolution {
  let parentRoot = resolve(baseDirPath);
  for (let i = 0; i < upDepth; i++) {
    parentRoot = dirname(parentRoot);
  }
  return resolveInsideRoot(docId, parentRoot, subRelPath, true);
}

/**
 * Parses and validates a local-doc://<docId>/<relPath> URL against the database
 * with strict directory jail / path-traversal checks.
 */
export function resolveLocalDocRequest(
  rawUrl: string,
  db: WorkbenchDatabase
): LocalDocResolution {
  // Parse raw scheme + authority before URL lowercasing, while still supporting URL parsing.
  const schemePrefix = `${LOCAL_DOC_SCHEME}://`;
  if (!rawUrl.toLowerCase().startsWith(schemePrefix)) {
    return { ok: false, status: 400, error: 'Invalid protocol scheme.' };
  }

  const afterScheme = rawUrl.slice(schemePrefix.length);
  const queryOrHashIdx = afterScheme.search(/[?#]/);
  const authorityAndPath = queryOrHashIdx >= 0 ? afterScheme.slice(0, queryOrHashIdx) : afterScheme;
  const firstSlashIdx = authorityAndPath.indexOf('/');

  const rawDocId = firstSlashIdx >= 0 ? authorityAndPath.slice(0, firstSlashIdx) : authorityAndPath;
  const rawRelPath = firstSlashIdx >= 0 ? authorityAndPath.slice(firstSlashIdx + 1) : '';

  let docId: string;
  let decodedRelPath: string;
  try {
    docId = decodeURIComponent(rawDocId).trim();
    decodedRelPath = decodeURIComponent(rawRelPath);
  } catch {
    return { ok: false, status: 400, error: 'Malformed URL encoding.' };
  }

  if (!docId) {
    return { ok: false, status: 404, error: 'Missing document identifier.' };
  }

  const doc =
    db.documents.getById(docId) ??
    (docId !== docId.toLowerCase() ? db.documents.getById(docId.toLowerCase()) : null);
  if (!doc) {
    return { ok: false, status: 404, error: 'Document not found.' };
  }

  // Reject null bytes immediately before resolving.
  if (decodedRelPath.includes('\0')) {
    return { ok: false, status: 403, error: 'Invalid null byte in path.' };
  }

  const normalizedSlashes = decodedRelPath.replace(/\\/g, '/');

  // 1) Absolute local image references (Markdown-only, image extensions only)
  if (normalizedSlashes === '__abs__' || normalizedSlashes.startsWith('__abs__/')) {
    if (doc.fileType !== 'md') {
      return {
        ok: false,
        status: 403,
        error: 'Absolute image paths are only allowed for Markdown documents.'
      };
    }
    const rawAbsPath = normalizedSlashes.slice('__abs__/'.length);
    const isWinAbs = /^[a-zA-Z]:\//.test(rawAbsPath);
    const isPosixAbs = process.platform !== 'win32' && rawAbsPath.startsWith('/');
    if (!rawAbsPath || (!isWinAbs && !isPosixAbs)) {
      return { ok: false, status: 403, error: 'Invalid absolute image path.' };
    }

    const resolvedTarget = resolve(rawAbsPath);
    if (!isImageFilePath(resolvedTarget)) {
      return {
        ok: false,
        status: 403,
        error: 'Only image files are allowed for absolute Markdown references.'
      };
    }

    let stat;
    try {
      stat = statSync(resolvedTarget);
    } catch {
      return { ok: false, status: 404, error: 'Requested image does not exist.' };
    }
    if (!stat.isFile()) {
      return { ok: false, status: 404, error: 'Requested resource is not a file.' };
    }

    try {
      const realTarget = realpathSync(resolvedTarget);
      if (!isImageFilePath(realTarget)) {
        return { ok: false, status: 403, error: 'Symlink target must be an image file.' };
      }
      const realStat = statSync(realTarget);
      if (!realStat.isFile()) {
        return { ok: false, status: 404, error: 'Requested resource is not a file.' };
      }
    } catch {
      return { ok: false, status: 404, error: 'Requested image cannot be accessed.' };
    }

    return {
      ok: true,
      status: 200,
      docId: doc.id,
      filePath: resolvedTarget,
      mimeType: getMimeType(resolvedTarget),
      fileSize: stat.size
    };
  }

  // 2) Parent-directory image references: __up__/<N>/<relPath> (Markdown-only, 1 <= N <= 6, image extensions only)
  if (normalizedSlashes === '__up__' || normalizedSlashes.startsWith('__up__/')) {
    if (doc.fileType !== 'md') {
      return {
        ok: false,
        status: 403,
        error: 'Parent directory image paths are only allowed for Markdown documents.'
      };
    }
    const match = /^__up__\/(\d+)\/(.+)$/.exec(normalizedSlashes);
    if (!match) {
      return { ok: false, status: 403, error: 'Invalid parent traversal path.' };
    }
    const upDepth = Number.parseInt(match[1], 10);
    const subRelPath = match[2];
    if (
      !Number.isInteger(upDepth) ||
      upDepth < 1 ||
      upDepth > MAX_PARENT_TRAVERSAL_DEPTH ||
      subRelPath.startsWith('/') ||
      /^[a-zA-Z]:/.test(subRelPath) ||
      subRelPath.split('/').some((seg) => seg === '..')
    ) {
      return { ok: false, status: 403, error: 'Parent traversal depth or path is forbidden.' };
    }

    const primary = resolveParentImageFromBase(doc.id, doc.dirPath, upDepth, subRelPath);
    if (primary.ok || primary.status !== 404) {
      return primary;
    }

    if (doc.storageMode === 'managed' && doc.originalPath) {
      return resolveParentImageFromBase(doc.id, dirname(doc.originalPath), upDepth, subRelPath);
    }

    return primary;
  }

  // 3) Standard document-directory-jailed relative path
  if (normalizedSlashes.startsWith('/') || /^[a-zA-Z]:/.test(normalizedSlashes)) {
    return { ok: false, status: 403, error: 'Absolute paths are forbidden.' };
  }

  // Default empty relative path to the document's own file name.
  const effectiveRelPath =
    normalizedSlashes.trim() === '' ? basename(doc.filePath) : normalizedSlashes;

  const primary = resolveInsideRoot(doc.id, doc.dirPath, effectiveRelPath, false);
  if (primary.ok || primary.status !== 404) {
    return primary;
  }

  // Fallback for managed Markdown documents: look up missing relative images in originalPath directory.
  if (
    doc.fileType === 'md' &&
    doc.storageMode === 'managed' &&
    doc.originalPath &&
    normalizedSlashes.trim() !== '' &&
    isImageFilePath(effectiveRelPath)
  ) {
    return resolveInsideRoot(doc.id, dirname(doc.originalPath), effectiveRelPath, true);
  }

  return primary;
}

/**
 * Builds the zero-dependency isolated scroll/anchor/selection postMessage bridge injected into local-doc HTML pages.
 */
export function buildHtmlBridgeScript(docId: string): string {
  const safeDocId = JSON.stringify(docId)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const scriptBody = `(function(){
try{
  if(window.__docWorkbenchBridgeLoaded)return;
  window.__docWorkbenchBridgeLoaded=true;
  var DOC_ID=${safeDocId};
  var suppressUntil=0;
  var lastSentAt=0;
  var throttleTimer=null;
  var restoreTimers=[];
  var selectionTimer=null;
  var lastHadSelection=false;
  var activeFlashCleanup=null;

  function postToParent(payload){
    try{
      if(window.parent&&window.parent!==window){
        payload.__docWorkbench=true;
        payload.docId=DOC_ID;
        window.parent.postMessage(payload,'*');
      }
    }catch(_e){}
  }

  function normalizeText(str){
    return String(str||'').replace(/\\s+/g,' ').trim();
  }

  function getScrollMetrics(){
    var docEl=document.documentElement;
    var body=document.body;
    var scrollY=window.scrollY||window.pageYOffset||(docEl?docEl.scrollTop:0)||(body?body.scrollTop:0)||0;
    var scrollHeight=Math.max(docEl?docEl.scrollHeight:0,body?body.scrollHeight:0);
    var clientHeight=window.innerHeight||(docEl?docEl.clientHeight:0)||0;
    var maxScroll=Math.max(0,scrollHeight-clientHeight);
    var percent=maxScroll>0?Math.min(100,Math.max(0,Math.round((scrollY/maxScroll)*1000)/10)):0;
    return{scrollY:Math.round(scrollY),maxScroll:maxScroll,percent:percent};
  }

  function findCurrentHeadingId(){
    try{
      var els=document.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id],section[id],article[id]');
      var current;
      for(var i=0;i<els.length;i++){
        var rect=els[i].getBoundingClientRect();
        if(rect.top<=120){
          current=els[i].getAttribute('id')||undefined;
        }else if(current){
          break;
        }
      }
      return current;
    }catch(_e){return undefined;}
  }

  function findHeadingForNode(node){
    var result={headingId:undefined,headingText:undefined};
    try{
      if(!node)return result;
      var targetEl=node.nodeType===1?node:node.parentElement;
      var els=document.querySelectorAll('h1,h2,h3,h4,h5,h6,section[id],article[id]');
      var matched=null;
      for(var i=0;i<els.length;i++){
        var el=els[i];
        if(targetEl&&(el===targetEl||el.contains(targetEl))){
          matched=el;
          break;
        }
        var pos=el.compareDocumentPosition(node);
        if(pos&4){
          matched=el;
        }else if(pos&2){
          break;
        }
      }
      if(matched){
        var id=matched.getAttribute('id')||matched.getAttribute('name')||'';
        var txt=normalizeText(matched.textContent).slice(0,80);
        if(id)result.headingId=id;
        if(txt)result.headingText=txt;
      }
    }catch(_e){}
    return result;
  }

  function collectAnchors(){
    var found=[];
    var seen={};
    var skipTags={SCRIPT:1,STYLE:1,META:1,LINK:1,HEAD:1,HTML:1,BODY:1,NOSCRIPT:1};
    function pushEl(el){
      if(found.length>=60||!el)return;
      if(skipTags[el.tagName])return;
      var id=el.getAttribute('id')||el.getAttribute('name')||'';
      if(!id||seen[id])return;
      seen[id]=true;
      var label=normalizeText(el.textContent||id).slice(0,60)||id;
      found.push({id:id,label:label,text:label});
    }
    try{
      var primary=document.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id],section[id],article[id]');
      for(var i=0;i<primary.length&&found.length<60;i++)pushEl(primary[i]);
      if(found.length<60){
        var fallback=document.querySelectorAll('a[name],[id]');
        for(var j=0;j<fallback.length&&found.length<60;j++)pushEl(fallback[j]);
      }
    }catch(_e){}
    return found;
  }

  function sendReadyAndAnchors(){
    var title=(document.title||'').trim();
    postToParent({type:'ready',title:title});
    postToParent({type:'anchors',title:title,anchors:collectAnchors()});
  }

  function emitScroll(){
    if(Date.now()<suppressUntil)return;
    var m=getScrollMetrics();
    var headingId=findCurrentHeadingId();
    var msg={type:'scroll',percent:m.percent,scrollY:m.scrollY,scrollTop:m.scrollY};
    if(headingId)msg.headingId=headingId;
    lastSentAt=Date.now();
    postToParent(msg);
  }

  function onScroll(){
    if(Date.now()<suppressUntil)return;
    var now=Date.now();
    var remaining=150-(now-lastSentAt);
    if(remaining<=0){
      if(throttleTimer){clearTimeout(throttleTimer);throttleTimer=null;}
      emitScroll();
    }else if(!throttleTimer){
      throttleTimer=setTimeout(function(){throttleTimer=null;emitScroll();},remaining);
    }
  }

  function emitSelection(){
    try{
      var sel=window.getSelection?window.getSelection():null;
      var rawText=sel&&!sel.isCollapsed?sel.toString():'';
      var text=normalizeText(rawText);
      if(!sel||sel.rangeCount===0||text.length<2){
        if(lastHadSelection){
          lastHadSelection=false;
          postToParent({type:'selection',text:''});
        }
        return;
      }
      var range=sel.getRangeAt(0);
      var rectObj=range.getBoundingClientRect();
      if((!rectObj||(rectObj.width===0&&rectObj.height===0))&&range.getClientRects){
        var rects=range.getClientRects();
        if(rects&&rects.length>0)rectObj=rects[0];
      }
      var m=getScrollMetrics();
      var heading=findHeadingForNode(range.startContainer);
      lastHadSelection=true;
      var msg={
        type:'selection',
        text:text.slice(0,600),
        scrollY:m.scrollY,
        percent:m.percent
      };
      if(heading.headingId)msg.headingId=heading.headingId;
      if(heading.headingText)msg.headingText=heading.headingText;
      if(rectObj&&(rectObj.width>0||rectObj.height>0)){
        msg.rect={
          top:Math.round(rectObj.top),
          left:Math.round(rectObj.left),
          bottom:Math.round(rectObj.bottom),
          width:Math.round(rectObj.width),
          height:Math.round(rectObj.height)
        };
      }
      postToParent(msg);
    }catch(_e){}
  }

  function scheduleSelectionEmit(){
    if(selectionTimer){clearTimeout(selectionTimer);}
    selectionTimer=setTimeout(function(){
      selectionTimer=null;
      emitSelection();
    },80);
  }

  function clearRestoreTimers(){
    for(var i=0;i<restoreTimers.length;i++)clearTimeout(restoreTimers[i]);
    restoreTimers=[];
  }

  function cancelRestoreOnUserInput(){
    if(restoreTimers.length>0)clearRestoreTimers();
  }

  function scrollInstant(y){
    try{window.scrollTo({top:y,left:0,behavior:'instant'});}catch(_e){window.scrollTo(0,y);}
  }

  function findAnchorElement(rawId){
    if(!rawId)return null;
    var cleanId=String(rawId).replace(/^#/,'');
    if(!cleanId)return null;
    var byId=document.getElementById(cleanId);
    if(byId)return byId;
    try{
      var esc=(typeof CSS!=='undefined'&&CSS.escape)?CSS.escape(cleanId):cleanId.replace(/"/g,'\\\\"');
      return document.querySelector('[name="'+esc+'"]');
    }catch(_e){return null;}
  }

  function flashElement(el){
    if(!el||!el.style)return;
    if(activeFlashCleanup){
      try{activeFlashCleanup();}catch(_e){}
      activeFlashCleanup=null;
    }
    var prevBg=el.style.backgroundColor;
    var prevShadow=el.style.boxShadow;
    var prevRadius=el.style.borderRadius;
    var prevTransition=el.style.transition;
    var fadeTimer=null;
    var clearTimer=null;
    var cleaned=false;

    function restoreStyle(){
      if(cleaned)return;
      cleaned=true;
      if(fadeTimer)clearTimeout(fadeTimer);
      if(clearTimer)clearTimeout(clearTimer);
      el.style.backgroundColor=prevBg;
      el.style.boxShadow=prevShadow;
      el.style.borderRadius=prevRadius;
      el.style.transition=prevTransition;
    }

    activeFlashCleanup=restoreStyle;
    el.style.transition='background-color 0.28s ease, box-shadow 0.28s ease';
    el.style.backgroundColor='rgba(251, 191, 36, 0.36)';
    el.style.boxShadow='0 0 0 4px rgba(251, 191, 36, 0.26)';
    if(!prevRadius)el.style.borderRadius='6px';

    fadeTimer=setTimeout(function(){
      if(cleaned)return;
      el.style.transition='background-color 0.9s ease, box-shadow 0.9s ease';
      el.style.backgroundColor='rgba(251, 191, 36, 0)';
      el.style.boxShadow='0 0 0 0 rgba(251, 191, 36, 0)';
    },1450);

    clearTimer=setTimeout(function(){
      restoreStyle();
      if(activeFlashCleanup===restoreStyle)activeFlashCleanup=null;
    },2400);
  }

  function findElementByQuote(rawQuote,headingId){
    var norm=normalizeText(rawQuote);
    if(norm.length<2)return null;
    var primary=norm.slice(0,80);
    var shortNeedle=norm.length>36?norm.slice(0,36):'';
    var anchorEl=headingId?findAnchorElement(headingId):null;
    var selector='p,li,td,th,pre,blockquote,h1,h2,h3,h4,h5,h6,article,section,div';
    var nodes;
    try{
      nodes=document.querySelectorAll(selector);
    }catch(_e){
      return null;
    }

    function matchWithNeedle(needle,ignoreCase){
      if(!needle)return null;
      var target=ignoreCase?needle.toLowerCase():needle;
      var matches=[];
      for(var i=0;i<nodes.length;i++){
        var el=nodes[i];
        if(!el||!el.textContent)continue;
        if(el.getClientRects&&el.getClientRects().length===0)continue;
        var txt=normalizeText(el.textContent);
        if(txt.length<target.length)continue;
        var hay=ignoreCase?txt.toLowerCase():txt;
        if(hay.indexOf(target)!==-1){
          matches.push({el:el,len:txt.length});
        }
      }
      if(matches.length===0)return null;
      var deepest=[];
      for(var a=0;a<matches.length;a++){
        var candidate=matches[a].el;
        var hasMatchedChild=false;
        for(var b=0;b<matches.length;b++){
          if(a!==b&&candidate.contains(matches[b].el)){
            hasMatchedChild=true;
            break;
          }
        }
        if(!hasMatchedChild)deepest.push(matches[a]);
      }
      var pool=deepest.length>0?deepest:matches;
      if(anchorEl&&pool.length>1){
        var afterAnchor=[];
        for(var c=0;c<pool.length;c++){
          var relPos=anchorEl.compareDocumentPosition(pool[c].el);
          if(anchorEl===pool[c].el||anchorEl.contains(pool[c].el)||(relPos&4)){
            afterAnchor.push(pool[c]);
          }
        }
        if(afterAnchor.length>0)pool=afterAnchor;
      }
      var best=pool[0];
      for(var k=1;k<pool.length;k++){
        if(pool[k].len<best.len)best=pool[k];
      }
      return best.el;
    }

    return matchWithNeedle(primary,false)
      ||matchWithNeedle(primary,true)
      ||(shortNeedle?matchWithNeedle(shortNeedle,false):null)
      ||(shortNeedle?matchWithNeedle(shortNeedle,true):null);
  }

  function applyRestore(targetY,targetPercent,targetHeadingId){
    suppressUntil=Date.now()+500;
    if(throttleTimer){clearTimeout(throttleTimer);throttleTimer=null;}
    var m=getScrollMetrics();
    if(typeof targetY==='number'&&isFinite(targetY)&&targetY>0){
      var topY=m.maxScroll>0?Math.min(m.maxScroll,Math.round(targetY)):Math.round(targetY);
      scrollInstant(topY);
      return;
    }
    if(typeof targetPercent==='number'&&isFinite(targetPercent)&&targetPercent>0){
      if(m.maxScroll>0){
        var pct=Math.min(100,Math.max(0,targetPercent));
        scrollInstant(Math.round((pct/100)*m.maxScroll));
        return;
      }
    }
    if(targetHeadingId){
      var el=findAnchorElement(targetHeadingId);
      if(el&&el.scrollIntoView){el.scrollIntoView({behavior:'auto',block:'start'});}
    }
  }

  window.addEventListener('scroll',onScroll,{passive:true});
  window.addEventListener('wheel',cancelRestoreOnUserInput,{passive:true});
  window.addEventListener('touchstart',cancelRestoreOnUserInput,{passive:true});
  window.addEventListener('pointerdown',cancelRestoreOnUserInput,{passive:true});
  document.addEventListener('mouseup',scheduleSelectionEmit,{passive:true});
  document.addEventListener('keyup',scheduleSelectionEmit,{passive:true});
  document.addEventListener('selectionchange',scheduleSelectionEmit);

  window.addEventListener('message',function(ev){
    var d=ev&&ev.data;
    if(!d||d.__docWorkbench!==true)return;
    if(d.docId&&d.docId!==DOC_ID)return;
    if(d.type==='restore'){
      clearRestoreTimers();
      var targetY=(typeof d.scrollY==='number'&&d.scrollY>0)?d.scrollY:((typeof d.scrollTop==='number'&&d.scrollTop>0)?d.scrollTop:null);
      var targetPercent=(typeof d.percent==='number'&&d.percent>0)?d.percent:null;
      var targetHeadingId=(typeof d.headingId==='string'&&d.headingId)?d.headingId:null;
      if(targetY===null&&targetPercent===null&&!targetHeadingId)return;
      applyRestore(targetY,targetPercent,targetHeadingId);
      restoreTimers.push(setTimeout(function(){applyRestore(targetY,targetPercent,targetHeadingId);},50));
      restoreTimers.push(setTimeout(function(){applyRestore(targetY,targetPercent,targetHeadingId);},250));
    }else if(d.type==='jump-anchor'){
      clearRestoreTimers();
      var anchorId=d.anchorId||d.headingId||'';
      var el=findAnchorElement(anchorId);
      if(el&&el.scrollIntoView){
        el.scrollIntoView({behavior:'smooth',block:'start'});
        flashElement(el);
      }else if(typeof d.percent==='number'&&isFinite(d.percent)){
        var m=getScrollMetrics();
        if(m.maxScroll>0){
          var pct=Math.min(100,Math.max(0,d.percent));
          window.scrollTo({top:Math.round((pct/100)*m.maxScroll),behavior:'smooth'});
        }
      }
    }else if(d.type==='jump-quote'){
      clearRestoreTimers();
      suppressUntil=Date.now()+700;
      var quote=typeof d.quote==='string'?d.quote:'';
      var qHeadingId=typeof d.headingId==='string'?d.headingId:'';
      var targetEl=quote?findElementByQuote(quote,qHeadingId):null;
      if(targetEl&&targetEl.scrollIntoView){
        targetEl.scrollIntoView({behavior:'smooth',block:'center'});
        flashElement(targetEl);
        return;
      }
      if(qHeadingId){
        var hEl=findAnchorElement(qHeadingId);
        if(hEl&&hEl.scrollIntoView){
          hEl.scrollIntoView({behavior:'smooth',block:'center'});
          flashElement(hEl);
          return;
        }
      }
      var jm=getScrollMetrics();
      if(typeof d.scrollY==='number'&&isFinite(d.scrollY)&&d.scrollY>=0){
        var clampedY=jm.maxScroll>0?Math.min(jm.maxScroll,Math.round(d.scrollY)):Math.round(d.scrollY);
        window.scrollTo({top:clampedY,behavior:'smooth'});
        return;
      }
      if(typeof d.percent==='number'&&isFinite(d.percent)&&jm.maxScroll>0){
        var jPct=Math.min(100,Math.max(0,d.percent));
        window.scrollTo({top:Math.round((jPct/100)*jm.maxScroll),behavior:'smooth'});
      }
    }
  });

  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',sendReadyAndAnchors,{once:true});
  }else{
    sendReadyAndAnchors();
  }
  window.addEventListener('load',sendReadyAndAnchors,{once:true});
}catch(_e){}
})();`;

  return `<script ${HTML_BRIDGE_SCRIPT_MARKER}>${scriptBody}</script>`;
}

/**
 * Injects the cross-origin scroll/anchor bridge script into an HTML Buffer before </body> (or </html> / end)
 * and returns a fresh UTF-8 Buffer so Content-Length can be accurately recomputed.
 */
export function injectHtmlBridgeScript(htmlBuffer: Buffer, docId: string): Buffer {
  const html = htmlBuffer.toString('utf8');
  if (html.includes(HTML_BRIDGE_SCRIPT_MARKER)) {
    return htmlBuffer;
  }

  const scriptTag = buildHtmlBridgeScript(docId);
  const lower = html.toLowerCase();
  const bodyCloseIdx = lower.lastIndexOf('</body>');

  let injected: string;
  if (bodyCloseIdx !== -1) {
    injected = `${html.slice(0, bodyCloseIdx)}${scriptTag}${html.slice(bodyCloseIdx)}`;
  } else {
    const htmlCloseIdx = lower.lastIndexOf('</html>');
    if (htmlCloseIdx !== -1) {
      injected = `${html.slice(0, htmlCloseIdx)}${scriptTag}${html.slice(htmlCloseIdx)}`;
    } else {
      injected = `${html}${scriptTag}`;
    }
  }

  return Buffer.from(injected, 'utf8');
}

/**
 * Registers the privileged scheme metadata synchronously before app.whenReady().
 */
export function registerDocSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: LOCAL_DOC_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ]);
}

/**
 * Handles a local-doc:// request, injecting the cross-origin scroll bridge into HTML responses
 * and recomputing Content-Length from the final UTF-8 Buffer to avoid truncation.
 */
export async function handleLocalDocRequest(
  request: Request,
  db: WorkbenchDatabase
): Promise<Response> {
  const resolution = resolveLocalDocRequest(request.url, db);
  if (!resolution.ok) {
    return new Response(resolution.error, {
      status: resolution.status,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8'
      }
    });
  }

  try {
    let data: Buffer = await readFile(resolution.filePath);
    if (resolution.mimeType.startsWith('text/html')) {
      data = injectHtmlBridgeScript(data, resolution.docId);
    }

    const rangeHeader = request.headers.get('range');

    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
      if (match) {
        const total = data.byteLength;
        const start = match[1] ? Number.parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(Number.parseInt(match[2], 10), total - 1) : total - 1;

        if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && start < total) {
          const chunk = data.subarray(start, end + 1);
          return new Response(new Uint8Array(chunk), {
            status: 206,
            headers: {
              'Content-Type': resolution.mimeType,
              'Content-Length': String(chunk.byteLength),
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'no-store'
            }
          });
        }
      }
    }

    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': resolution.mimeType,
        'Content-Length': String(data.byteLength),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      }
    });
  } catch {
    return new Response('Failed to read requested file.', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8'
      }
    });
  }
}

/**
 * Registers the read-only local-doc:// protocol handler after app.whenReady().
 */
export function registerDocProtocol(db: WorkbenchDatabase): void {
  protocol.handle(LOCAL_DOC_SCHEME, (request) => handleLocalDocRequest(request, db));
}
