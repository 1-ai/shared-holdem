// room-shim.js — claude.ai 아티팩트의 window.claude.use('room') 인터페이스를 PeerJS(WebRTC)로 흉내 낸다.
//
// 게임 코드가 쓰는 모양:
//   const room  = await window.claude.use('room');
//   const named = await room.join(name);
//   named.emit(topic, data) -> Promise
//   named.on(topic, m => { m.peer, m.data })  -> off()
//   named.onPeers(cb) -> off()
//   named.peers()     -> [{peer}]
//   named.leave()     -> Promise
//
// 구조: 방 이름마다 PeerJS ID 하나("허브")를 정한다. 먼저 들어온 브라우저가 그 ID를 차지해 허브가 되고,
// 나머지는 허브에 DataChannel로 붙는다(스타 구조). 허브는 받은 메시지를 다른 모든 참가자에게 중계하므로
// "방 안의 모두에게 방송"이라는 room 의미가 그대로 유지된다. 허브가 사라지면 남은 사람 중 하나가 허브를 이어받는다.
// 참가자 식별자(m.peer)는 접속마다 새로 만드는 논리 ID라서 허브가 바뀌어도 변하지 않는다.
// 메시지 내용은 게임이 이미 참가자별 ECDH + AES-GCM으로 암호화해서 넘기므로, 허브(=다른 참가자)나
// PeerJS 신호 서버는 패 정보를 읽을 수 없다. (hello/hk 같은 공개키 교환만 평문)
(function () {
  'use strict';
  const PREFIX = 'shared-holdem-v1-';   // 다른 앱과 ID가 겹치지 않게
  // 필요하면 index.html에서 window.SH_PEER_OPTIONS = { host, port, path, secure, config:{iceServers:[...]} } 로 덮어쓴다.
  const peerOpts = () => Object.assign({ debug: 0 }, window.SH_PEER_OPTIONS || {});
  const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);

  function joinNamed(name) {
    const hubId = PREFIX + String(name).replace(/[^A-Za-z0-9_-]/g, '_');
    const me = rid();
    const subs = new Map();          // topic -> Set(cb)
    const peerSubs = new Set();
    let left = false, peer = null, mode = null;   // mode: 'hub' | 'spoke' | null
    let hubConn = null;                           // spoke 모드: 허브로 가는 연결
    const conns = new Map();                      // hub 모드: conn -> mid
    let members = [me];
    let retryT = 0, attempt = 0;

    const deliver = (topic, data, from) => {
      const set = subs.get(topic); if (!set) return;
      for (const cb of [...set]) { try { cb({ peer: from, data, sameTab: false }); } catch (e) { console.error(e); } }
    };
    const setMembers = list => {
      const next = [...new Set(list)];
      const changed = next.length !== members.length || next.some((x, i) => x !== members[i]);
      members = next;
      if (changed) for (const cb of [...peerSubs]) { try { cb(); } catch (e) { console.error(e); } }
    };
    const hubBroadcastPeers = () => {
      const list = [me, ...new Set(conns.values())].filter(Boolean);
      setMembers(list);
      for (const c of conns.keys()) if (c.open) { try { c.send({ s: 'peers', list }); } catch (e) {} }
    };

    function cleanup() {
      clearTimeout(retryT); retryT = 0;
      if (hubConn) { try { hubConn.close(); } catch (e) {} hubConn = null; }
      for (const c of conns.keys()) { try { c.close(); } catch (e) {} }
      conns.clear();
      if (peer) { try { peer.destroy(); } catch (e) {} peer = null; }
      mode = null;
    }
    function scheduleRetry(ms) {
      if (left || retryT) return;
      cleanup();
      setMembers([me]);
      retryT = setTimeout(() => { retryT = 0; attach(); }, ms);
    }

    // 허브 모드: 들어오는 연결을 받아서 중계
    function becomeHub(p) {
      mode = 'hub'; attempt = 0;
      p.on('connection', c => {
        c.on('data', msg => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.s === 'hi') { conns.set(c, String(msg.mid || '').slice(0, 40)); hubBroadcastPeers(); return; }
          const from = conns.get(c); if (!from || typeof msg.t !== 'string') return;
          deliver(msg.t, msg.d, from);
          for (const o of conns.keys()) if (o !== c && o.open) { try { o.send({ t: msg.t, d: msg.d, p: from }); } catch (e) {} }
        });
        const drop = () => { if (conns.delete(c)) hubBroadcastPeers(); };
        c.on('close', drop); c.on('error', drop);
      });
      // 신호 서버와 끊겨도 기존 DataChannel은 살아 있으니 ID만 다시 등록
      p.on('disconnected', () => { if (!left && peer === p) setTimeout(() => { try { if (!p.destroyed) p.reconnect(); } catch (e) {} }, 1000); });
      hubBroadcastPeers();
    }

    // 스포크 모드: 허브에 붙기
    function becomeSpoke() {
      const p = new Peer(peerOpts()); peer = p;
      p.on('open', () => {
        if (peer !== p) return;
        const c = p.connect(hubId, { reliable: true, serialization: 'json' });
        hubConn = c;
        const t = setTimeout(() => { if (hubConn === c && !c.open) scheduleRetry(800); }, 8000);
        c.on('open', () => { clearTimeout(t); mode = 'spoke'; attempt = 0; try { c.send({ s: 'hi', mid: me }); } catch (e) {} });
        c.on('data', msg => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.s === 'peers' && Array.isArray(msg.list)) { setMembers(msg.list.map(String)); return; }
          if (typeof msg.t === 'string') deliver(msg.t, msg.d, String(msg.p || ''));
        });
        const lost = () => { if (hubConn === c) scheduleRetry(300 + Math.random() * 700); };
        c.on('close', lost); c.on('error', lost);
      });
      p.on('error', err => {
        if (peer !== p) return;
        const type = err && err.type;
        if (mode === 'spoke' && (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')) return; // 연결은 살아 있음
        // peer-unavailable: 허브가 막 사라짐 → 다시 허브 자리부터 시도
        scheduleRetry(err && err.type === 'peer-unavailable' ? 400 + Math.random() * 800 : 1500);
      });
      p.on('disconnected', () => { if (!left && peer === p && !p.destroyed) { try { p.reconnect(); } catch (e) {} } });
    }

    // 먼저 허브 ID를 차지해 보고, 이미 있으면 스포크로
    let firstResolve, firstReject, firstDone = false;
    const first = new Promise((res, rej) => { firstResolve = res; firstReject = rej; });
    const settle = (ok, err) => { if (firstDone) return; firstDone = true; ok ? firstResolve() : firstReject(err); };

    function attach() {
      if (left) return;
      attempt++;
      const p = new Peer(hubId, peerOpts()); peer = p;
      p.on('open', () => { if (peer !== p) return; becomeHub(p); settle(true); });
      p.on('error', err => {
        if (peer !== p) {
          return;
        }
        const type = err && err.type;
        if (type === 'unavailable-id') { try { p.destroy(); } catch (e) {} peer = null; becomeSpoke(); settle(true); return; }
        if (mode === 'hub' && (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')) return; // reconnect가 처리
        if (!firstDone && (type === 'browser-incompatible' || type === 'ssl-unavailable')) { settle(false, { code: type }); return; }
        if (!firstDone && attempt >= 3) settle(false, { code: type || 'network' });
        scheduleRetry(1500);
      });
    }
    attach();

    const named = {
      emit(topic, data) {
        if (left) return Promise.reject({ code: 'left' });
        if (mode === 'hub') {
          for (const c of conns.keys()) if (c.open) { try { c.send({ t: topic, d: data, p: me }); } catch (e) {} }
        } else if (mode === 'spoke' && hubConn && hubConn.open) {
          try { hubConn.send({ t: topic, d: data }); } catch (e) { return Promise.reject({ code: 'send' }); }
        }
        // 아직 연결 전이면 조용히 버린다(게임이 주기적으로 다시 보냄)
        return Promise.resolve();
      },
      on(topic, cb) {
        if (!subs.has(topic)) subs.set(topic, new Set());
        subs.get(topic).add(cb);
        return () => { const s = subs.get(topic); if (s) s.delete(cb); };
      },
      onPeers(cb) { peerSubs.add(cb); return () => peerSubs.delete(cb); },
      peers() { return members.map(id => ({ peer: id, self: id === me })); },
      reconnect() {
        if (left) return false;
        if (retryT) { clearTimeout(retryT); retryT = 0; }
        scheduleRetry(0);
        return true;
      },
      get self() { return me; },
      leave() { left = true; cleanup(); subs.clear(); peerSubs.clear(); return Promise.resolve(); },
    };
    return first.then(() => named);
  }

  const room = { join: joinNamed };
  window.claude = window.claude || {};
  if (typeof window.claude.use !== 'function') {
    window.claude.use = cap => {
      if (cap !== 'room') return Promise.reject({ code: 'unsupported' });
      if (typeof window.Peer !== 'function') return Promise.reject({ code: 'peerjs-missing' });
      return Promise.resolve(room);
    };
  }
  window.__SH_ROOM_SHIM = { prefix: PREFIX };
})();
