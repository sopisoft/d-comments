import type { Options } from '@xpadev-net/niconicomments';
import NiconiComments from '@xpadev-net/niconicomments';
import { getConfig, watchConfig } from '@/config/storage';
import type { Result } from '@/lib/types';
import type { Threads } from '@/types/api';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './core/constants';
import { mountOverlay, queryVideoElement } from './core/dom';
import type { RendererController } from './types';

export const createNiconiRenderer = async (): Promise<Result<RendererController, string>> => {
  const video = queryVideoElement();
  if (!video) return { error: 'Video element not found', ok: false };

  const { overlay } = mountOverlay(video);
  let canvas = overlay.querySelector<HTMLCanvasElement>('#d-comments-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'd-comments-canvas';
  }
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  Object.assign(canvas.style, {
    display: 'block',
    height: '100%',
    left: '0',
    objectFit: 'contain',
    pointerEvents: 'none',
    position: 'absolute',
    top: '0',
    width: '100%',
    zIndex: '2',
  });
  if (canvas.parentElement !== overlay) overlay.appendChild(canvas);

  const initialOpacity = await getConfig('comment_area_opacity_percentage');
  const initialScale = await getConfig('nicoarea_scale');
  const initialFps = await getConfig('comment_renderer_fps');
  const initialOffset = await getConfig('comment_timing_offset');
  const initialVisibility = await getConfig('show_comments_in_niconico_style');

  let offsetMs = initialOffset;
  let isVisible = initialVisibility;
  const options: Options = {
    format: 'v1',
    keepCA: true,
    scale: Math.max(initialScale / 100, 0),
    enableCustomCommands: true,
  };
  const clampFps = (value: number) => Math.min(120, Math.max(15, Math.round(Number.isFinite(value) ? value : 60)));
  let frameIntervalMs = 1000 / clampFps(initialFps);
  let lastDrawAt = performance.now();

  canvas.style.opacity = (initialOpacity / 100).toString();
  canvas.style.display = isVisible ? 'block' : 'none';
  overlay.style.display = isVisible ? 'block' : 'none';

  let renderer: NiconiComments | null = null;
  let rafId: number | null = null;
  let currentThreads: Threads = [];
  let disposed = false;

  const stopLoop = () => {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  };

  const draw = (currentVideo: HTMLVideoElement) => {
    const vpos = Math.max(0, Math.floor((currentVideo.currentTime * 1000 + offsetMs) / 10));
    return renderer?.drawCanvas(vpos) ?? false;
  };

  const canAnimate = (currentVideo: HTMLVideoElement | null): currentVideo is HTMLVideoElement =>
    Boolean(
      renderer && canvas.isConnected && currentVideo && !currentVideo.paused && !currentVideo.ended && !document.hidden
    );

  const tick = (now: number) => {
    rafId = null;
    const currentVideo = queryVideoElement();
    if (!canAnimate(currentVideo)) return;
    if (now - lastDrawAt >= frameIntervalMs) {
      lastDrawAt = now;
      draw(currentVideo);
    }
    rafId = requestAnimationFrame(tick);
  };

  const syncPlayback = () => {
    const currentVideo = queryVideoElement();
    if (currentVideo && !document.hidden) draw(currentVideo);
    if (!canAnimate(currentVideo)) stopLoop();
    else if (rafId === null) rafId = requestAnimationFrame(tick);
  };

  const events = new AbortController();
  const eventOptions = { capture: true, signal: events.signal };
  for (const name of ['play', 'pause', 'seeked', 'ended']) {
    document.addEventListener(
      name,
      (event) => {
        if (event.target === queryVideoElement()) syncPlayback();
      },
      eventOptions
    );
  }
  document.addEventListener('visibilitychange', syncPlayback, eventOptions);

  const clearRenderer = () => {
    stopLoop();
    renderer?.clear();
    renderer?.destroy();
    renderer = null;
  };

  const rebuild = () => {
    if (!isVisible || currentThreads.length === 0) return clearRenderer();
    clearRenderer();
    if (!canvas.isConnected) return;
    const canvasRenderer = new NiconiComments.internal.renderer.CanvasRenderer(canvas);
    renderer = new NiconiComments(canvasRenderer, currentThreads, options);
    lastDrawAt = performance.now();
    syncPlayback();
  };

  const applyVisibility = (visible: boolean) => {
    isVisible = visible;
    canvas.style.display = visible ? 'block' : 'none';
    overlay.style.display = visible ? 'block' : 'none';
    (visible ? rebuild : clearRenderer)();
  };

  const stops: (() => void)[] = [];
  stops.push(
    watchConfig('comment_area_opacity_percentage', (value) => {
      canvas.style.opacity = (value / 100).toString();
    })
  );
  stops.push(
    watchConfig('nicoarea_scale', (value) => {
      options.scale = Math.max(value / 100, 0);
      rebuild();
    })
  );
  stops.push(
    watchConfig('comment_renderer_fps', (value) => {
      frameIntervalMs = 1000 / clampFps(value);
      lastDrawAt = performance.now();
    })
  );
  stops.push(
    watchConfig('show_comments_in_niconico_style', (value) => {
      applyVisibility(value);
    })
  );
  stops.push(
    watchConfig('comment_timing_offset', (value) => {
      offsetMs = value;
      syncPlayback();
    })
  );

  const setThreads = (threads: Threads): Threads => {
    currentThreads = threads;
    rebuild();
    return currentThreads;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    events.abort();
    clearRenderer();
    for (const stop of stops) stop();
    canvas.style.display = 'none';
    overlay.style.display = 'none';
  };

  return { ok: true, value: { dispose, setThreads } };
};
