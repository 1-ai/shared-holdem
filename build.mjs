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
@media (max-width:600px){
  :root{--cw:clamp(40px,13vw,64px)}
  body{padding:8px max(10px,env(safe-area-inset-right,0px)) calc(12px + env(safe-area-inset-bottom,0px)) max(10px,env(safe-area-inset-left,0px));font-size:14px}
  .wrap{gap:9px}
  header{align-items:flex-start;gap:8px}
  header h1{font-size:24px;line-height:1.2}
  header h1 small{display:block;margin:2px 0 0;font-size:11px}
  .hbtns{width:100%;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
  .hbtns button{min-height:44px;padding:8px 9px}
  .hbtns .netchip{grid-column:1/-1;justify-self:start}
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
  .controls{padding:11px;gap:9px}
  .controls .hint{font-size:12.5px}
  .btns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
  .btns button{min-height:44px;padding:9px 8px}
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
for (const [a, b] of swaps) {
  if (body.includes(a)) body = body.split(a).join(b);
  else console.warn('⚠ 문구를 찾지 못해 그대로 둡니다:', a.slice(0, 40) + '…');
}
body = body.replace(/<meta name="claude:[^"]*"[^>]*>\s*/g, '');
if (body.includes('</style>')) body = body.replace('</style>', `${MOBILE_CSS}\n</style>`);
else throw new Error('원본에서 </style>을 찾지 못했어요 — 모바일 스타일을 넣을 위치를 확인하세요.');
const boardRender = "$('#board').innerHTML=T(boardHTML());";
if (!body.includes(boardRender)) throw new Error('원본에서 보드 렌더링 코드를 찾지 못했어요 — 카드 애니메이션 적용 위치를 확인하세요.');
body = body.replace(boardRender, `const boardEl=$('#board'), boardHTMLNext=T(boardHTML());
  if(boardEl.innerHTML!==boardHTMLNext){boardEl.innerHTML=boardHTMLNext;
    if(matchMedia('(prefers-reduced-motion: no-preference)').matches){boardEl.classList.remove('deal');void boardEl.offsetWidth;boardEl.classList.add('deal');}}`);

const out = head + body.trimEnd() + '\n</html>\n';
writeFileSync(join(here, 'index.html'), out);
console.log(`index.html 생성 완료 (${out.length.toLocaleString()}자)`);
