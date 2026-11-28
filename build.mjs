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

const out = head + body.trimEnd() + '\n</html>\n';
writeFileSync(join(here, 'index.html'), out);
console.log(`index.html 생성 완료 (${out.length.toLocaleString()}자)`);
