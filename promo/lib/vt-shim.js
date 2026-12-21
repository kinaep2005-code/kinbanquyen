// Virtual time for deterministic frame capture. Off until __vt.engage().
(() => {
  const P = performance, W = window;
  const nNow = P.now.bind(P), nRaf = W.requestAnimationFrame.bind(W), nCaf = W.cancelAnimationFrame.bind(W);
  const nST = W.setTimeout.bind(W), nCT = W.clearTimeout.bind(W), nSI = W.setInterval.bind(W), nCI = W.clearInterval.bind(W);
  const nDate = Date.now;
  const V = (W.__vt = { on: false, t: 0, t0: 0, d0: 0, raf: new Map(), tm: new Map(), id: 1e8, log: [], anims: new WeakMap() });
  P.now = () => (V.on ? V.t : nNow());
  Date.now = () => (V.on ? V.d0 + (V.t - V.t0) : nDate());
  W.requestAnimationFrame = (cb) => { if (!V.on) return nRaf(cb); const id = ++V.id; V.raf.set(id, cb); return id; };
  W.cancelAnimationFrame = (id) => { if (!V.raf.delete(id)) nCaf(id); };
  W.setTimeout = (cb, ms = 0, ...a) => {
    if (!V.on || typeof cb !== 'function') return nST(cb, ms, ...a);
    const id = ++V.id; ms = Math.max(0, +ms || 0); V.tm.set(id, { at: V.t + ms, cb, a, iv: 0 }); V.log.push([V.t, ms]); return id;
  };
  W.clearTimeout = (id) => { if (!V.tm.delete(id)) nCT(id); };
  W.setInterval = (cb, ms = 0, ...a) => {
    if (!V.on || typeof cb !== 'function') return nSI(cb, ms, ...a);
    const id = ++V.id; ms = Math.max(1, +ms || 1); V.tm.set(id, { at: V.t + ms, cb, a, iv: ms }); return id;
  };
  W.clearInterval = (id) => { if (!V.tm.delete(id)) nCI(id); };
  V.engage = () => { if (V.on) return; V.t = nNow(); V.t0 = V.t; V.d0 = nDate(); V.on = true; };
  const runTimers = (until) => {
    for (let guard = 0; guard < 5000; guard++) {
      let best = null, bid = 0;
      for (const [id, x] of V.tm) if (x.at <= until && (!best || x.at < best.at)) { best = x; bid = id; }
      if (!best) break;
      if (best.at > V.t) V.t = best.at;
      if (best.iv) best.at += best.iv; else V.tm.delete(bid);
      try { best.cb(...best.a); } catch (e) { console.error('vt timer', e); }
    }
  };
  // drive CSS animations/transitions on virtual time
  const syncAnims = () => {
    if (!document.getAnimations) return;
    for (const a of document.getAnimations()) {
      let s = V.anims.get(a);
      if (s === undefined) { s = V.t - (a.currentTime || 0); V.anims.set(a, s); try { a.pause(); } catch {} }
      try { a.currentTime = V.t - s; } catch {}
    }
  };
  const tick = () => new Promise((r) => nST(r, 0));
  // advance virtual clock by ms, fire due timers (yielding to microtasks/real events), then one animation frame
  V.step = async (ms) => {
    const target = V.t + ms;
    for (let i = 0; i < 3; i++) { runTimers(target); await tick(); }
    V.t = target;
    syncAnims();
    const q = [...V.raf]; V.raf.clear();
    for (const [, cb] of q) { try { cb(V.t); } catch (e) { console.error('vt raf', e); } }
    await tick();
    syncAnims();
  };
  V.native = { now: nNow, setTimeout: nST };
})();
