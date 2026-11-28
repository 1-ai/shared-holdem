# 공유 홀덤 — 웹 배포판

claude.ai 아티팩트(`../shared-holdem.html`)를 claude.ai 밖에서도 쓸 수 있게 만든 독립 웹사이트입니다.

| 파일 | 역할 |
|---|---|
| `index.html` | 배포할 페이지. **직접 고치지 말고** `build.mjs`로 다시 만듭니다. |
| `room-shim.js` | claude.ai의 `window.claude.use('room')`를 PeerJS(WebRTC)로 흉내 내는 전송 계층 |
| `game-log.js` | 게임 로그 애드온: 단계별 예측 승률·메이드 확률·칩 흐름·장기 통계 기록과 보기 화면 |
| `build.mjs` | 원본에서 `index.html`을 만드는 스크립트 |
| `.nojekyll` | GitHub Pages가 파일을 가공하지 않게 하는 빈 파일 |

## 원본이 바뀌었을 때

```bash
node web/build.mjs
```

(`새 폴더`에서 실행) 원본에 doctype/charset/viewport를 붙이고, PeerJS와 `room-shim.js`를 게임 스크립트보다 먼저 불러오게 하고, claude.ai 전용 안내 문구 두 개를 웹용으로 바꿉니다. 문구를 못 찾으면 경고만 하고 계속합니다. `window.claude.use('room')` 호출이 없어지면 멈춥니다.

## 게임 로그 (game-log.js)

헤더의 **게임 로그** 버튼으로 엽니다. 첫 탭은 **리플레이**입니다. 끝난 게임을 한 수씩(또는 재생 버튼으로 0.5~4배속) 다시 돌려 볼 수 있습니다.
- **왼쪽 테이블:** 모든 사람의 카드(방장·AI 대전 화면), 공유카드(아직 비공개면 점선), 교체용 더미 순서, 일반 더미 장수, A/B 팩 색
- **오른쪽 패널:** 그 순간 각자 예측한 승률·메이드 확률(지금 패 그대로 / 다음 교체에서 최선의 선택을 했을 때), "지금 쇼다운하면" 누가 이기는지, 장기 성적(이 게임 지금까지 + 저장된 게임 누적), 칩 흐름, 진행 기록
- **조작:** ←/→ 키로 한 수씩, 스페이스로 재생/멈춤, ⏮/⏭로 라운드 이동, 슬라이더로 원하는 위치로 이동

나머지 탭(이 게임 요약 / 라운드별 / 장기 통계)은 표로 된 통계입니다. 원본 게임 코드는 건드리지 않고, 게임이 내보내는 `window.__SH`(G 상태, `evalHand`, `cmpH`, `describe`, `FULL`)만 읽어서 기록합니다. 원본 구조가 바뀌어 이것들이 없어지면 버튼이 나타나지 않을 뿐 게임은 그대로 돌아갑니다.

- **기록 시점:** 라운드마다 개인카드 확정 → 1차 교체 후 → 중간 공개 후 → 최종 공개 후 → 결과
- **예측 승률:** 그 시점에 그 플레이어가 정당하게 알 수 있던 카드만으로 모의 대결 500번(참가자 화면은 700번)을 돌린 승률입니다. 게임의 AI·도우미와 같은 규칙을 씁니다.
- **메이드 확률·메이드율:** 고른 족보(원페어 이상 ~ 풀하우스 이상) 이상이 될 확률(예측), 그리고 실제로 그렇게 끝난 비율입니다.
- **★ 현재 앞섬:** 모든 카드를 아는 시점에서 그 단계에 바로 쇼다운했다면 이기는 사람입니다. 방장·AI 대전 화면에서만 나옵니다.
- **장기 통계:** 이 브라우저에 저장된 최근 12게임을 이름별로 합칩니다. 라운드 승률, 쇼다운 승률, 폴드율, 메이드율, 평균 예측 승률, 운(실제−예측), 예측 오차(브라이어 점수), 라운드당 칩을 보여 줍니다.
- **공정성:** 진행 중인 게임은 잠겨 있어 끝난 뒤에만 볼 수 있습니다. 온라인 참가자 화면에는 자기 카드와, 쇼다운에서 드러난 남의 카드만 기록됩니다. 온라인 방장 화면은 게임이 끝나면 참가자 카드까지 모두 볼 수 있습니다.
- **저장:** `localStorage`의 `sh_gamelog_v1` 키에 저장됩니다. "기록 파일로 저장" 버튼으로 JSON 파일을 받을 수 있습니다.

## 로컬에서 실행

```bash
python -m http.server 8765 --directory web
```

http://localhost:8765 를 엽니다. 온라인 대전은 탭 두 개로 시험할 수 있습니다(한쪽에서 방 만들기, 다른 쪽에서 방 코드 입력).
`file://`로 바로 열어도 AI 대전은 되지만, 온라인 대전은 http(s)에서 여는 것이 안전합니다.

## 온라인 대전 전송 계층

### 비교

| 방식 | 계정 | 무료 범위 | 장점 | 단점 |
|---|---|---|---|---|
| **PeerJS (WebRTC) — 채택** | 필요 없음 | 공개 신호 서버 `0.peerjs.com` 무료(SLA 없음) | 설정 0, 데이터가 브라우저끼리 직접 오감, 서버 비용 없음 | 공개 서버가 가끔 느리거나 막힘. 일부 모바일망·회사망(대칭 NAT)에서는 TURN 중계가 필요할 수 있음 |
| Firebase Realtime Database | Google 계정 + 프로젝트 | Spark: 동시 접속 100, 저장 1GB, 월 10GB 전송 | 매우 안정적, NAT 문제 없음 | 프로젝트 설정·보안 규칙 필요, 설정값이 페이지에 들어감 |
| Supabase Realtime | Supabase 계정 | 무료: 동시 접속 200, 월 메시지 200만 | Broadcast 채널이 room 모양과 거의 같음 | 무료 프로젝트는 1주일 안 쓰면 일시정지 |
| Cloudflare Workers + Durable Objects | Cloudflare 계정 | Workers 무료 하루 10만 요청, DO 무료 플랜 있음 | 내가 통제하는 WebSocket 서버, 가장 깔끔 | 서버 코드 배포·관리 필요 |

계정 없이 바로 쓸 수 있어서 PeerJS로 만들었습니다. 연결이 불안정하다는 사람이 많아지면 `room-shim.js`만 Firebase나 Supabase 버전으로 바꾸면 됩니다. 게임 코드는 그대로 둡니다.

### 동작 방식

- 방 이름(`sh-<코드>`)마다 PeerJS ID `shared-holdem-v1-sh-<코드>`를 하나 정합니다. 먼저 들어온 브라우저(보통 방장)가 그 ID를 차지해 **허브**가 되고, 나머지는 허브에 DataChannel로 붙습니다.
- 허브는 받은 메시지를 다른 모든 참가자에게 중계합니다. 그래서 room의 `emit`(방 전체 방송) / `on` / `peers` / `onPeers` / `leave` 의미가 그대로 유지됩니다.
- 참가자 ID(`m.peer`)는 접속할 때마다 새로 만드는 논리 ID입니다. 새로고침한 참가자는 기존처럼 `localStorage` 토큰으로 자기 자리를 되찾습니다(시험해 봤고 약 10초 걸림).
- **참가자별 ECDH + AES-GCM 암호화는 그대로입니다.** 허브가 된 브라우저나 PeerJS 서버는 공개키(`hello`/`hk`)만 보고, 패 정보(`st`, `join`)는 읽을 수 없습니다.
- 허브가 떠나면 남은 사람 중 하나가 허브 ID를 이어받습니다. 다만 방장이 떠나면 게임 엔진도 사라지므로 게임은 끝납니다(원본과 같음).

### 자체 신호 서버나 TURN을 쓰려면

`index.html`에서 `room-shim.js`보다 먼저 아래처럼 넣습니다(`build.mjs`의 `head`에 추가하면 매번 들어감).

```html
<script>window.SH_PEER_OPTIONS={config:{iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'turn:내-turn-서버:3478',username:'…',credential:'…'}]}};</script>
```

## 무료 정적 호스팅 배포

배포할 것은 `web` 폴더 전체(`index.html`, `room-shim.js`, `.nojekyll`)뿐입니다. `build.mjs`와 `README.md`는 같이 올라가도 상관없습니다.

| 호스팅 | 계정 | 방법 | 주소 예시 |
|---|---|---|---|
| **Netlify Drop** | Netlify(가입 무료) | 가장 쉬움. 브라우저에서 폴더를 끌어다 놓기 | `xxx.netlify.app` |
| GitHub Pages | GitHub | 저장소에 올리고 Pages 켜기. 수정 이력이 남음 | `아이디.github.io/shared-holdem` |
| Cloudflare Pages | Cloudflare | 대시보드에서 폴더 업로드 또는 `wrangler pages deploy web` | `xxx.pages.dev` |

### A. Netlify Drop (추천: 가장 빠름)
1. https://app.netlify.com/drop 에 접속해 로그인합니다.
2. `새 폴더\web` 폴더를 페이지에 끌어다 놓습니다.
3. 나온 `https://…netlify.app` 주소를 친구와 나눕니다. 다시 올릴 때는 사이트의 **Deploys** 탭에 폴더를 다시 끌어다 놓습니다.

### B. GitHub Pages
```bash
cd "새 폴더/web"
git init -b main
git add index.html room-shim.js .nojekyll README.md build.mjs
git commit -m "공유 홀덤 웹 배포판"
gh repo create shared-holdem --public --source . --push
gh api -X POST repos/{owner}/shared-holdem/pages -f "source[branch]=main" -f "source[path]=/"
```
1~2분 뒤 `https://<아이디>.github.io/shared-holdem/`에서 열립니다. (`build.mjs`는 `../shared-holdem.html`을 읽으므로, 빌드는 지금처럼 `새 폴더`에서 합니다.) GitHub Pages 무료판은 공개 저장소가 필요합니다.

### C. Cloudflare Pages
```bash
npx wrangler pages deploy web --project-name shared-holdem
```
처음 실행하면 브라우저에서 Cloudflare 로그인을 요청합니다.

## 알려진 한계
- PeerJS 공개 신호 서버는 무료 공용 서비스라 가끔 연결이 느리거나 실패할 수 있습니다. 실패하면 방을 다시 만들면 됩니다.
- 아주 드물게 방 코드가 다른 사람의 방과 겹치면 그 방에 붙습니다. 5자리 코드라 3,300만 가지가 넘어서 현실적으로는 거의 일어나지 않습니다.
- 대칭 NAT 환경(일부 LTE/5G, 회사망)에서는 연결이 안 될 수 있습니다. 이때는 TURN 서버를 설정해야 합니다(위 참고).
