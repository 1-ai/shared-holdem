// 원본 아티팩트(../shared-holdem.html)에서 웹 배포용 index.html을 만든다.
// 원본이 바뀔 때마다:  node web/build.mjs   (새 폴더에서)  또는  node build.mjs  (web 폴더에서)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'shared-holdem.html'), 'utf8').replace(/^﻿/, '');

if (/^\s*<!doctype/i.test(src)) throw new Error('원본에 이미 doctype이 있어요 — build.mjs의 머리말 처리를 확인하세요.');
if (!src.includes("window.claude.use('room')")) throw new Error("원본에서 window.claude.use('room')를 찾지 못했어요 — 온라인 연결 코드가 바뀐 것 같아요.");

const PEERJS = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js';
const MOBILE_CSS = `
/* Mobile layout and touch targets */
.netchip{border:0;color:var(--fg);font:inherit;cursor:pointer}
.discard-mark{display:inline-flex;align-items:center;gap:5px;margin:2px 0 0 8px;color:var(--felt-muted);font-size:11px;white-space:nowrap}
.discard-mark .card{--cw:26px;width:26px;height:37px;border-radius:4px;padding:2px}
.discard-mark .card .bk{font-size:9px;padding:0 3px}
.chip-flight{position:fixed;left:0;top:0;width:20px;height:20px;border-radius:50%;border:2px solid #f6d778;background:radial-gradient(circle at 35% 30%,#fff2ad,var(--brass) 55%,#8d6a24);box-shadow:0 2px 7px #0008;pointer-events:none;z-index:1000}
.winner-seat,#seatYou.winner-seat{outline:2px solid var(--brass);outline-offset:2px}
@media (max-width:600px){
  :root{--cw:clamp(40px,13vw,64px)}
  body{padding:8px max(10px,env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) max(10px,env(safe-area-inset-left,0px));font-size:14px}
  .wrap{gap:9px}
  header{align-items:flex-start;gap:8px}
  header h1{font-size:24px;line-height:1.2}
  header h1 small{display:block;margin:2px 0 0;font-size:11px}
  .hbtns{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
  .hbtns button{min-height:44px;padding:8px 9px}
  .hbtns .netchip{grid-column:1/-1;justify-self:start;min-height:0;padding:4px 10px}
  .layout{gap:9px}
  .table{padding:10px;border-radius:14px;gap:10px;box-shadow:inset 0 0 0 4px rgba(0,0,0,.18)}
  .opps{grid-template-columns:minmax(0,1fr);gap:7px}
  .oseat{--cw:clamp(38px,11vw,52px);padding:7px 8px;gap:8px}
  .oseat .chips{font-size:16px}
  .oseat .cards{gap:4px}
  .seat{gap:8px}
  .seat-info{min-width:0}
  .cards{gap:5px;min-height:calc(var(--cw)*1.42)}
  .board{gap:6px;padding:8px 0}
  .slots{gap:5px}
  .slot{min-width:0}
  .sl-l{font-size:10px}
  .info{gap:5px 9px;font-size:11px}
  .info .pot{font-size:14px}
  .card{border-radius:6px;padding:3px 4px 7px}
  .card.clickable:hover{transform:none}
  .card.sel{transform:translateY(-6px)}
  .controls{position:sticky;bottom:calc(6px + env(safe-area-inset-bottom,0px));z-index:10;padding:11px;gap:9px;max-height:min(50dvh,390px);overflow-y:auto;box-shadow:0 5px 18px rgba(0,0,0,.2)}
  .controls .hint{font-size:12.5px}
  .btns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
  .btns button{min-height:44px;padding:9px 8px}
  .btns button.primary{grid-column:1/-1}
  .btns button:only-child{grid-column:1/-1}
  .slider{align-items:stretch;gap:7px}
  .slider input{flex-basis:100%;min-height:34px}
  .quick{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));width:100%}
  .quick button{min-height:40px}
  aside{max-height:200px}
  .box{padding:18px 15px;gap:12px;max-height:calc(100dvh - 24px);overflow:auto}
  .box h2{font-size:23px}
  .box label{align-items:flex-start;flex-wrap:wrap}
  .box select,.box input:not([type=checkbox]){min-height:42px;font-size:16px}
  .box button{min-height:44px}
  dialog{width:calc(100% - 16px);max-height:calc(100dvh - 16px)}
  .rules{padding:16px 14px;max-height:calc(100dvh - 80px)}
  .rules table{font-size:11.5px}
  .rules td,.rules th{padding:4px}
  .steps span{padding:5px 9px}
}
@media (max-width:360px){
  :root{--cw:40px}
  .info{font-size:10.5px}
  .betsum b{font-size:18px}
  .sd-row{gap:7px;padding:7px}
}
@media (prefers-reduced-motion:no-preference){
  .board.deal .card:not(.empty){animation:mobileDeal .2s ease-out both}
  @keyframes mobileDeal{from{opacity:.55;transform:translateY(-5px) scale(.97)}to{opacity:1;transform:translateY(0) scale(1)}}
  .winner-reveal{animation:winnerReveal .55s cubic-bezier(.2,.8,.2,1) both}
  .winner-pop{animation:winnerPop .65s ease-out both}
  @keyframes winnerReveal{0%{opacity:.45;transform:translateY(8px) scale(.98)}65%{opacity:1;transform:translateY(-2px) scale(1.015)}100%{transform:none}}
  @keyframes winnerPop{0%{box-shadow:0 0 0 0 rgba(201,162,74,0)}45%{box-shadow:0 0 0 5px rgba(201,162,74,.45)}100%{box-shadow:0 0 0 2px rgba(201,162,74,.8)}}
}
@media (prefers-reduced-motion:reduce){
  .board .card:not(.empty){animation:none}
  *{scroll-behavior:auto!important}
}
`;
const head = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="2~4인 공유 카드 홀덤 — AI 대전과 온라인 대전">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%231d5c43'/%3E%3Ctext x='32' y='46' font-size='40' text-anchor='middle' fill='%23fff'%3E%E2%99%A0%3C/text%3E%3C/svg%3E">
<script src="${PEERJS}" crossorigin="anonymous"></script>
<script src="room-shim.js"></script>
<script src="game-log.js" defer></script>
`;

// claude.ai 전용 안내 문구를 웹용으로 바꾼다 (문구가 바뀌어 못 찾으면 경고만)
const swaps = [
  ['이 화면에서는 온라인 대전을 쓸 수 없어요. claude.ai에 로그인한 상태로 이 페이지를 열어야 하고, 참가자에게도 이 페이지가 (참여자 권한 이상으로) 공유되어 있어야 해요.',
   '온라인 대전을 쓸 수 없어요. 실시간 연결 라이브러리(PeerJS)를 불러오지 못했거나 이 브라우저가 WebRTC를 지원하지 않아요. 새로고침하거나 다른 브라우저로 열어 보세요.'],
  ['실시간 연결 가능 — 한 명이 방을 만들고, 나머지는 방 코드로 참가하세요 (최대 4인).',
   '실시간 연결 가능 — 한 명이 방을 만들고, 나머지는 같은 주소에서 방 코드로 참가하세요 (최대 4인, 브라우저끼리 직접 연결).'],
];
let body = src;
const replaceRequired = (before, after, label) => {
  if (!body.includes(before)) throw new Error(`원본에서 ${label} 위치를 찾지 못했어요.`);
  body = body.replace(before, after);
};
for (const [a, b] of swaps) {
  if (body.includes(a)) body = body.split(a).join(b);
  else console.warn('⚠ 문구를 찾지 못해 그대로 둡니다:', a.slice(0, 40) + '…');
}
body = body.replace(/<meta name="claude:[^"]*"[^>]*>\s*/g, '');
if (body.includes('</style>')) body = body.replace('</style>', `${MOBILE_CSS}\n</style>`);
else throw new Error('원본에서 </style>을 찾지 못했어요 — 모바일 스타일을 넣을 위치를 확인하세요.');
replaceRequired('<span id="netChip" class="netchip" hidden></span>', '<button id="netChip" type="button" class="netchip" hidden aria-label="온라인 연결 상태"></button>', '온라인 연결 버튼');
replaceRequired('<p id="netStatus" class="netstatus" aria-live="polite"></p>', '<p id="netStatus" class="netstatus" aria-live="polite"></p>\n      <button type="button" id="netRetry" hidden>연결 다시 시도</button>', '연결 재시도 버튼');
replaceRequired('return cardHTML(c,{back:true,neutral:true});', 'return cardHTML(c,{back:true});', '상대 카드 팩 표시');
replaceRequired('function renderSeats(){if(!G)return;$(\'#opps\').innerHTML=T(range(G.n).filter(p=>p!==0).map(oppHTML).join(\'\'));$(\'#seatYou\').innerHTML=T(meHTML());}', 'function renderSeats(){if(!G)return;$(\'#opps\').innerHTML=T(range(G.n).filter(p=>p!==0).map(oppHTML).join(\'\'));$(\'#seatYou\').innerHTML=T(meHTML());}\nfunction discardMark(p){\n  const c=G.rinfo&&G.rinfo.discard&&G.rinfo.discard[p];if(!c)return\'\';\n  return`<div class="discard-mark" aria-label="비공개 폐기 카드, ${c.pack}팩">${cardHTML(c,{back:true})}<span>폐기 · 비공개</span></div>`;\n}', '비공개 폐기 표시');
replaceRequired('return`<div class="${cls}">${bubbleHTML(p)}<div class="seat-info">', 'return`<div class="${cls}${G.won&&G.won[p]>0?\' winner-seat\':\'\'}" data-seat="${p}">${bubbleHTML(p)}<div class="seat-info">', '상대 좌석 칩 애니메이션 위치');
replaceRequired('<div class="cards">${G.out[p]?\'\':handCards(p)}</div></div>`;', '<div class="cards">${G.out[p]?\'\':handCards(p)}</div>${discardMark(p)}</div>`;', '상대 비공개 폐기 팩 표시');
replaceRequired('$(\'#seatYou\').classList.toggle(\'turn\',G.turn===0);', '$(\'#seatYou\').classList.toggle(\'turn\',G.turn===0);$(\'#seatYou\').classList.toggle(\'winner-seat\',!!(G.won&&G.won[0]>0));', '내 승자 좌석 표시');
replaceRequired('<div class="cards">${G.out[0]?\'<span class="muted">탈락 — 관전 중</span>\':cards}</div>`;', '<div class="cards">${G.out[0]?\'<span class="muted">탈락 — 관전 중</span>\':cards}</div>${discardMark(0)}`;', '내 비공개 폐기 팩 표시');
replaceRequired('let G=null,TOKEN=0,SEQ=0,localRes=null,remoteRes={};', 'let G=null,TOKEN=0,SEQ=0,localRes=null,remoteRes={},RENDER_SNAPSHOT=null;', '칩 이동 상태');
replaceRequired('function newGame(cfg){\n  TOKEN++;localRes=null;remoteRes={};', 'function newGame(cfg){\n  TOKEN++;localRes=null;remoteRes={};RENDER_SNAPSHOT=null;', '새 게임 렌더 상태');
replaceRequired('h:arr(G.hand.map((hh,p)=>hh.map(c=>p===v||G.pub.has(c.id)||showH(p)?c.id:-3))),', 'h:arr(G.hand.map((hh,p)=>hh.map(c=>p===v||G.pub.has(c.id)||showH(p)?c.id:c.pack===\'A\'?-3:-4))),', '온라인 상대 카드 팩 정보');
replaceRequired('po:G.publicOut.map(c=>c.id),dc:G.rinfo.discard[v]?G.rinfo.discard[v].id:-9,', 'po:G.publicOut.map(c=>c.id),dc:G.rinfo.discard[v]?G.rinfo.discard[v].id:-9,\n    dcp:arr(G.rinfo.discard.map((c,p)=>!c?-9:p===v?c.id:c.pack===\'A\'?-1:-2)),', '온라인 비공개 폐기 팩 정보');
replaceRequired("const vcard=x=>x>=0?FULL[x]:{id:-(++hidN),r:-1,s:'?',pack:x===-1?'A':x===-2?'B':'?',hidden:true};", "const vcard=x=>x>=0?FULL[x]:{id:-(++hidN),r:-1,s:'?',pack:x===-1||x===-3?'A':x===-2||x===-4?'B':'?',hidden:true};", '온라인 뒷면 팩 디코딩');
replaceRequired('rinfo:{discard:[d.dc>=0?FULL[d.dc]:null],repl:d.rp.map', 'rinfo:{discard:d.dcp?d.dcp.map(x=>x===-9?null:x>=0?FULL[x]:vcard(x)):[d.dc>=0?FULL[d.dc]:null],repl:d.rp.map', '온라인 비공개 폐기 카드 복원');
replaceRequired("const netStatus=h=>{$('#netStatus').innerHTML=h;};", "const netStatus=(h,retry='')=>{$('#netStatus').innerHTML=h;const b=$('#netRetry');b.hidden=!retry;if(retry)b.dataset.retry=retry;};", '연결 실패 재시도 상태');
replaceRequired("c.className='netchip '+(ok?'ok':'bad');c.textContent=`방 ${NET.code} · ${txt}`;", "c.className='netchip '+(ok?'ok':'bad');c.textContent=`방 ${NET.code} · ${txt}${ok?'':' · 탭해 재시도'}`;c.disabled=ok;c.title=ok?'온라인 연결 상태':'연결이 불안정합니다. 눌러서 다시 연결해 보세요.';c.setAttribute('aria-label',c.title);", '연결 상태 재시도 표시');
replaceRequired('ok=NET.lobby.length>0;txt=`참가 ${NET.lobby.length}명 대기`;', 'ok=true;txt=`참가 ${NET.lobby.length}명 대기`;', '빈 대기방 연결 상태');
replaceRequired('const room=await ROOMP;if(!room||!CRY)return;', "const room=await ROOMP;if(!room||!CRY){netStatus('온라인 연결을 사용할 수 없어요. 인터넷 연결과 브라우저의 WebRTC 지원을 확인해 주세요.','host');return;}", '방 생성 실패 안내');
replaceRequired("let named;try{named=await room.join('sh-'+code.toLowerCase());}catch(e){netStatus(`방을 열지 못했어요 (${e&&e.code||'오류'}).`);return;}", "let named;try{named=await room.join('sh-'+code.toLowerCase());}catch(e){netStatus(`방을 열지 못했어요 (${e&&e.code||'오류'}). 인터넷을 확인하고 다시 시도해 주세요.`,'host');return;}", '방 생성 재시도 안내');
replaceRequired('const room=await ROOMP;if(!room||!CRY)return;', "const room=await ROOMP;if(!room||!CRY){netStatus('온라인 연결을 사용할 수 없어요. 인터넷 연결과 브라우저의 WebRTC 지원을 확인해 주세요.','join');return;}", '방 참가 실패 안내');
replaceRequired("let named;try{named=await room.join('sh-'+code.toLowerCase());}catch(e){netStatus(`참가하지 못했어요 (${e&&e.code||'오류'}).`);return;}", "let named;try{named=await room.join('sh-'+code.toLowerCase());}catch(e){netStatus(`참가하지 못했어요 (${e&&e.code||'오류'}). Wi-Fi나 다른 네트워크에서 다시 시도해 보세요.`,'join');return;}", '방 참가 재시도 안내');
replaceRequired('실시간 연결 가능 — 한 명이 방을 만들고, 나머지는 같은 주소에서 방 코드로 참가하세요 (최대 4인, 브라우저끼리 직접 연결).', '실시간 연결 가능 — 한 명이 방을 만들고, 나머지는 같은 주소에서 방 코드로 참가하세요. 일부 LTE/5G나 회사 Wi-Fi에서는 직접 연결이 막힐 수 있어요. 실패하면 다시 시도하거나 Wi-Fi와 모바일망을 바꿔 보세요.', '모바일망 안내');
replaceRequired("$('#hostBtn').addEventListener('click',hostRoom);", "$('#netRetry').addEventListener('click',()=>{const mode=$('#netRetry').dataset.retry;const b=$('#netRetry');b.disabled=true;b.textContent='연결을 다시 시도하는 중…';const p=mode==='host'?hostRoom():joinRoom();Promise.resolve(p).finally(()=>{b.disabled=false;b.textContent='연결 다시 시도';});});\n$('#netChip').addEventListener('click',()=>{if(!NET.named||!NET.named.reconnect)return;$('#netChip').disabled=true;$('#netChip').textContent=`방 ${NET.code} · 재연결 중…`;NET.named.reconnect();setTimeout(updNetChip,1200);setTimeout(updNetChip,3200);});\n$('#hostBtn').addEventListener('click',hostRoom);", '재연결 버튼 동작');
const boardRender = "$('#board').innerHTML=T(boardHTML());";
if (!body.includes(boardRender)) throw new Error('원본에서 보드 렌더링 코드를 찾지 못했어요 — 카드 애니메이션 적용 위치를 확인하세요.');
body = body.replace(boardRender, `const boardEl=$('#board'), boardHTMLNext=T(boardHTML());
  const boardDealKey=JSON.stringify(G.comm.map(e=>[e.card.id,e.owner,e.revealed]));
  const boardDealChanged=boardEl.dataset.dealKey!==boardDealKey;
  if(boardEl.innerHTML!==boardHTMLNext){boardEl.innerHTML=boardHTMLNext;
    if(boardDealChanged&&matchMedia('(prefers-reduced-motion: no-preference)').matches){boardEl.classList.remove('deal');void boardEl.offsetWidth;boardEl.classList.add('deal');}}
  boardEl.dataset.dealKey=boardDealKey;`);
replaceRequired('function render(){\n  if(!G)return;', 'function render(){\n  if(!G)return;\n  const previous=RENDER_SNAPSHOT;', '렌더링 애니메이션 상태');
const renderTail = [
  "  renderChat();",
  "  const wonNow=!!(G.showdown||(G.won&&G.won.some(x=>x>0)));",
  "  if(previous&&previous.gid===G.gid){",
  "    if(previous.stack)for(let p=0;p<G.n;p++){",
  "      const delta=G.stack[p]-previous.stack[p];if(!delta)continue;",
  "      const player=p===0?$('#seatYou'):document.querySelector('.oseat[data-seat=\"'+p+'\"]');",
  "      const seatChip=player&&player.querySelector('.chips'),pot=$('#board .pot');",
  "      if(delta<0)flyChip(seatChip,pot);else flyChip(pot,seatChip);",
  "    }",
  "    if(wonNow&&!previous.winner){document.querySelector('.controls .sd,.controls .result')?.classList.add('winner-reveal');document.querySelectorAll('.winner-seat,#seatYou.winner-seat').forEach(el=>el.classList.add('winner-pop'));}",
  "  }",
  "  RENDER_SNAPSHOT={gid:G.gid,stack:G.stack.slice(),winner:wonNow};",
  "}",
  "function flyChip(from,to){",
  "  if(!from||!to||!window.matchMedia||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;",
  "  const a=from.getBoundingClientRect(),b=to.getBoundingClientRect();if(!a.width||!b.width)return;",
  "  const x=a.left+a.width/2-10,y=a.top+a.height/2-10,dx=b.left+b.width/2-(a.left+a.width/2),dy=b.top+b.height/2-(a.top+a.height/2);",
  "  const token=document.createElement('span');token.className='chip-flight';token.setAttribute('aria-hidden','true');token.style.transform='translate('+x+'px,'+y+'px) scale(.7)';document.body.append(token);",
  "  if(typeof token.animate!=='function'){token.remove();return;}",
  "  const motion=token.animate([{transform:'translate('+x+'px,'+y+'px) scale(.7)',opacity:0},{transform:'translate('+(x+dx*.72)+'px,'+(y+dy*.72)+'px) scale(1.15)',opacity:1,offset:.72},{transform:'translate('+(x+dx)+'px,'+(y+dy)+'px) scale(.5)',opacity:0}],{duration:460,easing:'cubic-bezier(.2,.75,.3,1)'});motion.onfinish=()=>token.remove();",
  "}",
].join('\n');
replaceRequired('  renderChat();\n}', renderTail, '칩 이동·승리 모션');

const out = head + body.trimEnd() + '\n</html>\n';
writeFileSync(join(here, 'index.html'), out);
console.log(`index.html 생성 완료 (${out.length.toLocaleString()}자)`);
