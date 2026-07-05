/**
 * FlappySOL auto-play bot
 * https://www.flappysol.gg/
 *
 * Paste into the browser console on the game page, or run via `npm run bot`.
 */
(function FlappySolBot() {
  if (window.__flappySolBot?.stop) {
    window.__flappySolBot.stop();
  }

  const PHYSICS = {
    fallPerTick: 15,
    flapLift: 75,
    gameTolerance: 25,
  };

  const CONFIG = {
    tickMs: 16,
    flapCooldownMs: 105,
    /** Aim this far down the gap (0.5 = center). Lower = less ceiling hits */
    targetGapRatio: 0.62,
    /** Min distance from top-pipe edge before allowing another flap */
    topClearance: 38,
    /** Min distance from bottom-pipe edge before we must flap */
    bottomClearance: 20,
    /** Lookahead when picking the active pipe column */
    lookaheadFactor: 0.35,
    debug: false,
  };

  const log = (...args) => CONFIG.debug && console.log("[FlappySOL Bot]", ...args);

  function getFiber(dom) {
    if (!dom) return null;
    return (
      dom[Object.keys(dom).find((k) => k.startsWith("__reactFiber$"))] ||
      dom[Object.keys(dom).find((k) => k.startsWith("__reactInternalInstance$"))]
    );
  }

  function walkFiber(fiber, visit) {
    if (!fiber) return;
    visit(fiber);
    let child = fiber.child;
    while (child) {
      walkFiber(child, visit);
      child = child.sibling;
    }
  }

  function looksLikeGameApi(value) {
    return (
      value &&
      typeof value.fly === "function" &&
      value.bird?.position &&
      Array.isArray(value.pipes)
    );
  }

  /** Find the React game context (bird, pipes, fly, isStarted, ...). */
  function findGameApi() {
    const roots = [
      document.querySelector("main"),
      document.querySelector('[tabindex="0"]'),
      document.body,
    ].filter(Boolean);

    for (const root of roots) {
      const fiber = getFiber(root);
      if (!fiber) continue;

      let api = null;
      walkFiber(fiber, (node) => {
        if (looksLikeGameApi(node.memoizedProps?.value)) {
          api = node.memoizedProps.value;
        }

        let hook = node.memoizedState;
        while (hook) {
          if (looksLikeGameApi(hook.memoizedState)) {
            api = hook.memoizedState;
          }
          hook = hook.next;
        }

        let dep = node.dependencies;
        while (dep) {
          const ctx = dep.firstContext;
          if (looksLikeGameApi(ctx?.memoizedValue)) {
            api = ctx.memoizedValue;
          }
          dep = dep.next;
        }
      });
      if (api) return api;
    }
    return null;
  }

  function getGameArea() {
    return (
      document.querySelector("main [tabindex='0']") ||
      document.querySelector("main .flex-1.pb-28") ||
      document.querySelector("main")
    );
  }

  function areaRect() {
    const area = getGameArea();
    return area?.getBoundingClientRect() ?? null;
  }

  function getBirdElement() {
    const area = getGameArea();
    if (!area) return null;
    const birdInner = area.querySelector('[style*="bird.png"]');
    return birdInner?.closest(".absolute") ?? birdInner?.parentElement;
  }

  /** Group pipe columns from DOM when React state is unavailable. */
  function readPipesFromDom() {
    const area = getGameArea();
    const rect = areaRect();
    if (!area || !rect) return [];

    const columns = new Map();
    for (const img of area.querySelectorAll('img[src*="pipe.png"]')) {
      const el = img.parentElement;
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const x = Math.round(r.left);
      const entry = columns.get(x) ?? { x: r.left - rect.left, tops: [], bottoms: [] };
      const centerY = r.top + r.height / 2 - rect.top;
      const isTop = el.style.rotate === "180deg" || getComputedStyle(el).rotate === "180deg";
      if (isTop) entry.tops.push(r);
      else entry.bottoms.push(r);
      columns.set(x, entry);
    }

    return [...columns.values()]
      .map((col) => {
        const top = col.tops[0];
        const bottom = col.bottoms[0];
        if (!top || !bottom) return null;
        return {
          x: col.x,
          width: top.width,
          gapTop: top.bottom - rect.top,
          gapBottom: bottom.top - rect.top,
        };
      })
      .filter(Boolean);
  }

  function readBirdFromDom() {
    const bird = getBirdElement();
    const rect = areaRect();
    if (!bird || !rect) return null;
    const r = bird.getBoundingClientRect();
    const y = r.top - rect.top;
    return {
      x: r.left - rect.left,
      y,
      width: r.width,
      height: r.height,
      top: y,
      centerY: y + r.height / 2,
      bottom: r.bottom - rect.top,
    };
  }

  function pipesFromState(api) {
    const birdX = api.bird.position.x;
    const tolerance = api.pipe?.tolerance ?? 25;
    const birdRight = birdX + api.bird.size.width - tolerance;

    return api.pipes
      .map((pipe) => {
        const x = pipe.top.position.x;
        const width = pipe.top.size.width;
        const gapTop = pipe.top.position.y + pipe.top.size.height;
        const gapBottom = pipe.bottom.position.y;
        return { x, width, gapTop, gapBottom, scored: pipe.scored };
      })
      .filter((pipe) => pipe.x + pipe.width > birdX - pipe.width)
      .sort((a, b) => a.x - b.x);
  }

  function birdFromState(api) {
    const { x, y } = api.bird.position;
    const { width, height } = api.bird.size;
    return {
      x,
      y,
      width,
      height,
      top: y,
      centerY: y + height / 2,
      bottom: y + height,
    };
  }

  function chooseTargetPipe(pipes, bird) {
    if (!pipes.length) return null;

    const inColumn = pipes.find(
      (p) => bird.x + bird.width > p.x && bird.x < p.x + p.width
    );
    if (inColumn) return inColumn;

    const ahead = pipes.find(
      (p) => p.x + p.width * CONFIG.lookaheadFactor > bird.x
    );
    return ahead ?? pipes[0];
  }

  function tooCloseToCeiling(birdTop, gapTop) {
    return birdTop <= gapTop + CONFIG.topClearance;
  }

  function flapWouldHitCeiling(birdTop, gapTop) {
    return birdTop - PHYSICS.flapLift <= gapTop + CONFIG.topClearance;
  }

  function shouldFlap({ bird, targetPipe, windowHeight, isStarted }) {
    if (!isStarted || !bird) return false;

    if (bird.bottom >= windowHeight - CONFIG.bottomClearance) {
      return true;
    }

    if (!targetPipe) {
      return bird.centerY > windowHeight * 0.65;
    }

    const gapTop = targetPipe.gapTop;
    const gapBottom = targetPipe.gapBottom;
    const gapHeight = gapBottom - gapTop;
    const targetY = gapTop + gapHeight * CONFIG.targetGapRatio;

    if (tooCloseToCeiling(bird.top, gapTop)) {
      return false;
    }

    if (bird.bottom >= gapBottom - CONFIG.bottomClearance) {
      return !flapWouldHitCeiling(bird.top, gapTop);
    }

    const predictedCenter = bird.centerY + PHYSICS.fallPerTick;
    const needsFlap = predictedCenter > targetY;

    if (!needsFlap) return false;
    if (flapWouldHitCeiling(bird.top, gapTop)) return false;

    return true;
  }

  let lastFlapAt = 0;
  let intervalId = null;
  let overlay = null;
  let autoStartAttempted = false;

  function flap(api) {
    const now = performance.now();
    if (now - lastFlapAt < CONFIG.flapCooldownMs) return;
    lastFlapAt = now;

    if (api?.fly) {
      api.fly();
    } else {
      getGameArea()?.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    }
  }

  function tick() {
    const api = findGameApi();
    const isStarted = api?.isStarted ?? false;

    if (api && !api.isStarted && api.isReady && !autoStartAttempted) {
      autoStartAttempted = true;
      api.handleWindowClick?.();
      return;
    }

    let bird;
    let pipes;
    let windowHeight;

    if (api?.bird?.position) {
      bird = birdFromState(api);
      pipes = pipesFromState(api);
      windowHeight = api.window?.height || getGameArea()?.clientHeight || 600;
    } else {
      bird = readBirdFromDom();
      pipes = readPipesFromDom();
      const rect = areaRect();
      windowHeight = rect?.height ?? 600;
      if (!bird || !pipes.length) return;
    }

    const targetPipe = chooseTargetPipe(pipes, bird);

    if (shouldFlap({ bird, targetPipe, windowHeight, isStarted: api ? isStarted : true })) {
      log("flap", { birdY: bird.centerY, targetPipe, score: api?.rounds?.at(-1)?.score });
      flap(api);
    }
  }

  function createOverlay() {
    overlay = document.createElement("div");
    overlay.id = "flappysol-bot-overlay";
    overlay.innerHTML = `
      <style>
        #flappysol-bot-overlay {
          position: fixed;
          top: 12px;
          left: 12px;
          z-index: 99999;
          font: 12px/1.4 ui-monospace, monospace;
          color: #14f195;
          background: rgba(15, 23, 42, 0.92);
          border: 1px solid rgba(20, 241, 149, 0.35);
          border-radius: 10px;
          padding: 10px 12px;
          pointer-events: none;
          box-shadow: 0 8px 24px rgba(0,0,0,0.35);
        }
        #flappysol-bot-overlay strong { color: #fff; }
      </style>
      <div><strong>FlappySOL Bot</strong> running</div>
      <div>Stop: <code>__flappySolBot.stop()</code></div>
    `;
    document.body.appendChild(overlay);
  }

  function start() {
    createOverlay();
    intervalId = window.setInterval(tick, CONFIG.tickMs);
    console.log(
      "%cFlappySOL Bot started",
      "color:#14f195;font-weight:bold",
      "— call __flappySolBot.stop() to disable"
    );
  }

  function stop() {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    overlay?.remove();
    overlay = null;
    console.log("%cFlappySOL Bot stopped", "color:#f87171;font-weight:bold");
  }

  window.__flappySolBot = {
    start,
    stop,
    config: CONFIG,
    findGameApi,
  };

  start();
})();
