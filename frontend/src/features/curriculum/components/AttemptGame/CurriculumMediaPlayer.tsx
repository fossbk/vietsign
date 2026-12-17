"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { Gauge, RotateCcw, SwitchCamera } from "lucide-react";
import { ZoomToggleIcon } from "../CurriculumVisuals";

interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(n: number, allow: boolean): void;
  setPlaybackRate(n: number): void;
  getAvailablePlaybackRates(): number[];
  mute(): void;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        options: Record<string, unknown>,
      ) => YTPlayer;
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeReady: Promise<void> | null = null;
function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve();
  if (!youtubeReady) {
    youtubeReady = new Promise<void>((resolve, reject) => {
      const prior = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prior?.();
        resolve();
      };
      let script = document.querySelector<HTMLScriptElement>(
        "script[data-vietsign-youtube]",
      );
      if (!script) {
        script = document.createElement("script");
        script.src = "https://www.youtube.com/iframe_api";
        script.dataset.vietsignYoutube = "true";
        document.head.append(script);
      }
      script.addEventListener(
        "error",
        () => {
          youtubeReady = null;
          script?.remove();
          reject(new Error("Không tải được trình phát YouTube"));
        },
        { once: true },
      );
    });
  }
  return youtubeReady;
}

interface Props {
  videoUrl: string;
  title?: string;
  autoPlay?: boolean;
  loop?: boolean;
  showControls?: boolean;
  compact?: boolean;
  className?: string;
  aspectRatio?: string;
  height?: string;
  playbackRate?: number;
  replayToken?: number;
  provider?: "file" | "youtube" | "lookup";
  /** Unified expand/collapse callback synchronized with LearningItemRenderer */
  isZoomed?: boolean;
  onToggleZoom?: () => void;
  zoomAriaLabel?: string;
  /** Optional camera angle switcher integrated directly into the unified bar */
  hasAngles?: boolean;
  angleAriaLabel?: string;
  onSwitchAngle?: () => void;
}

export function CurriculumMediaPlayer({
  videoUrl,
  title,
  autoPlay = true,
  loop = true,
  showControls = true,
  compact = false,
  className = "",
  aspectRatio = "16/9",
  height,
  playbackRate = 1,
  replayToken = 0,
  provider,
  isZoomed = false,
  onToggleZoom,
  zoomAriaLabel,
  hasAngles = false,
  angleAriaLabel,
  onSwitchAngle,
}: Props) {
  const id = useId();
  const video = useRef<HTMLVideoElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const youtube = useRef<YTPlayer | null>(null);
  const youtubeInstance = useRef<YTPlayer | null>(null);
  const [error, setError] = useState("");
  const [speed, setSpeed] = useState(playbackRate);
  const [ready, setReady] = useState(false);
  const [supported, setSupported] = useState<number[]>([0.5, 1, 1.5, 2]);

  const youtubeId = videoUrl?.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/,
  )?.[1];
  const image = /\.(webp|png|jpe?g|gif|svg)(?:\?.*)?$/i.test(videoUrl || "");
  const lookup =
    provider === "lookup" || /\/dictionary(?:[/?#]|$)/i.test(videoUrl || "");
  const speedRef = useRef(playbackRate);
  speedRef.current = speed;

  const claim = () =>
    window.dispatchEvent(new CustomEvent("vietsign:media-active", { detail: id }));

  useEffect(() => {
    const pause = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) {
        video.current?.pause();
        if (typeof youtube.current?.pauseVideo === "function") {
          youtube.current.pauseVideo();
        }
      }
    };
    window.addEventListener("vietsign:media-active", pause);
    return () => window.removeEventListener("vietsign:media-active", pause);
  }, [id]);

  useEffect(() => {
    if (!youtubeId) return;
    let active = true;
    const target = host.current;
    if (!target) return;
    setReady(false);
    setError("");
    youtube.current = null;
    loadYouTube()
      .then(() => {
        if (!active || !window.YT) return;
        const inner = document.createElement("div");
        target.replaceChildren(inner);
        const player = new window.YT.Player(inner, {
          width: "100%",
          height: "100%",
          host: "https://www.youtube-nocookie.com",
          videoId: youtubeId,
          playerVars: {
            autoplay: autoPlay ? 1 : 0,
            controls: showControls ? 1 : 0,
            // Synchronize zoom/fullscreen: hide duplicate YouTube fullscreen icon
            // when our unified universal expand/collapse button is provided.
            fs: onToggleZoom ? 0 : 1,
            modestbranding: 1,
            iv_load_policy: 3,
            mute: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin,
            loop: loop ? 1 : 0,
            playlist: loop ? youtubeId : undefined,
          },
          events: {
            onReady: () => {
              if (!active) return;
              youtube.current = player;
              player.mute();
              const rates = player.getAvailablePlaybackRates();
              setSupported(rates.length ? rates : [1]);
              player.setPlaybackRate(speedRef.current);
              setReady(true);
              if (autoPlay) {
                claim();
                player.playVideo();
              }
            },
            onStateChange: (event: { data: number }) => {
              if (active && event.data === 1) claim();
            },
            onError: () => {
              if (active) {
                setError(
                  "Video YouTube chưa phát được. Kiểm tra quyền nhúng hoặc thử lại.",
                );
              }
            },
          },
        });
        youtubeInstance.current = player;
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      youtube.current = null;
      if (typeof youtubeInstance.current?.destroy === "function") {
        youtubeInstance.current.destroy();
      }
      youtubeInstance.current = null;
      target.replaceChildren();
    };
    // Only source/provider/fullscreen-sync changes recreate the external player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [youtubeId, autoPlay, loop, showControls, Boolean(onToggleZoom)]);

  useEffect(() => {
    setSpeed(playbackRate);
    speedRef.current = playbackRate;
    if (video.current) video.current.playbackRate = playbackRate;
    if (typeof youtube.current?.setPlaybackRate === "function") {
      youtube.current.setPlaybackRate(playbackRate);
    }
  }, [playbackRate]);

  useEffect(() => {
    const current = video.current;
    return () => {
      current?.pause();
    };
  }, [videoUrl]);

  const replay = () => {
    if (video.current) {
      video.current.currentTime = 0;
      void video.current
        .play()
        .catch(() => setError("Hãy chạm nút phát để xem video."));
    }
    if (
      typeof youtube.current?.seekTo === "function" &&
      typeof youtube.current?.playVideo === "function"
    ) {
      claim();
      youtube.current.seekTo(0, true);
      youtube.current.playVideo();
    }
  };

  useEffect(() => {
    if (replayToken > 0) replay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayToken]);

  if (lookup) {
    return (
      <div className="rounded-[14px] border-2 border-[#f3d47c] bg-[#fff0ce] p-4 text-[#794208]">
        <p className="text-sm font-bold">
          Nguồn này là trang tra cứu, chưa có video phát trực tiếp.
        </p>
        <a
          href={videoUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block text-sm font-extrabold text-[#125a9f] underline"
        >
          Mở nguồn ký hiệu
        </a>
      </div>
    );
  }

  if (image) {
    return (
      <div
        className={`flex w-full min-w-0 items-center justify-center overflow-hidden rounded-[14px] bg-white ${className}`}
        style={{ height, aspectRatio: height ? undefined : aspectRatio }}
      >
        <Image
          unoptimized
          width={640}
          height={480}
          src={videoUrl}
          alt={title || "Minh họa"}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  if (!videoUrl) {
    return (
      <p
        role="status"
        className="rounded-[14px] border border-[#f3d47c] bg-[#fff0ce] p-4 text-sm font-bold text-[#794208]"
      >
        Chưa có video mẫu.
      </p>
    );
  }

  const effectiveZoomLabel = isZoomed
    ? "Thu nhỏ màn hình"
    : zoomAriaLabel || `Phóng to ${title || "học liệu"}`;

  const ctrlBtnSize = compact ? "min-h-9 min-w-9 px-2" : "min-h-11 min-w-11 px-2.5";

  return (
    <div
      className={`relative z-0 isolate w-full min-w-0 overflow-hidden rounded-[16px] border-2 border-[#163d66] bg-[#0e2238] text-white shadow-sm ${className}`}
    >
      <div
        className="w-full overflow-hidden bg-gradient-to-b from-[#174676] to-[#0e2238]"
        style={{
          height,
          aspectRatio: height ? undefined : aspectRatio,
          minHeight: youtubeId ? (compact ? 140 : 196) : undefined,
        }}
      >
        {youtubeId ? (
          <div
            ref={host}
            className="h-full w-full [&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full [&_iframe]:max-w-full"
          />
        ) : (
          <video
            key={videoUrl}
            ref={video}
            src={videoUrl}
            title={title}
            className={`h-full w-full object-contain ${onToggleZoom ? "cur-nofs" : ""}`}
            autoPlay={autoPlay}
            muted
            playsInline
            loop={loop}
            controls={showControls}
            controlsList={onToggleZoom ? "nofullscreen" : undefined}
            onPlay={claim}
            onLoadedMetadata={() => {
              if (video.current) video.current.playbackRate = speedRef.current;
              setReady(true);
              setError("");
            }}
            onError={() =>
              setError("Không tải được video mẫu. Hãy kiểm tra học liệu.")
            }
          />
        )}
      </div>

      {error && (
        <p role="alert" className="bg-[#23190f] px-3 py-2 text-xs font-bold text-amber-200">
          {error}
        </p>
      )}

      {showControls && (
        <div
          className={`flex flex-wrap items-center bg-[#102843] text-sm ${
            compact ? "gap-1.5 px-2 py-1.5" : "gap-2 px-2.5 py-2"
          }`}
        >
          {/* Replay icon button */}
          <button
            type="button"
            disabled={!!youtubeId && !ready}
            onClick={replay}
            aria-label="↻ Xem lại"
            title="Xem lại"
            className={`inline-flex items-center justify-center rounded-[11px] border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40 ${ctrlBtnSize}`}
          >
            <RotateCcw size={compact ? 16 : 18} strokeWidth={2.4} aria-hidden="true" />
          </button>

          {/* Speed selector with icon */}
          <label
            title="Tốc độ phát"
            className={`inline-flex items-center gap-1.5 rounded-[11px] border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/15 ${
              compact ? "min-h-9 px-2" : "min-h-11 px-2.5"
            }`}
          >
            <Gauge size={compact ? 15 : 17} strokeWidth={2.2} aria-hidden="true" className="text-sky-200" />
            <span className="sr-only">Tốc độ phát</span>
            <select
              aria-label="Tốc độ phát"
              value={speed}
              onChange={(e) => {
                const rate = Number(e.target.value);
                setSpeed(rate);
                if (video.current) video.current.playbackRate = rate;
                if (typeof youtube.current?.setPlaybackRate === "function") {
                  youtube.current.setPlaybackRate(rate);
                }
              }}
              className={`cursor-pointer bg-transparent pr-1 font-extrabold text-white focus:outline-none [&_option]:bg-[#102843] [&_option]:text-white ${
                compact ? "min-h-8 text-xs" : "min-h-10 text-sm"
              }`}
            >
              {[0.5, 1, 1.5, 2].map((n) => (
                <option
                  disabled={!!youtubeId && !supported.includes(n)}
                  key={n}
                  value={n}
                >
                  {n}×
                </option>
              ))}
            </select>
          </label>

          {/* Optional alternate camera angle icon button */}
          {hasAngles && onSwitchAngle && (
            <button
              type="button"
              onClick={onSwitchAngle}
              aria-label={angleAriaLabel || "Đổi góc quay"}
              title={angleAriaLabel || "Đổi góc quay"}
              className={`inline-flex items-center justify-center rounded-[11px] border border-white/25 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-white ${ctrlBtnSize}`}
            >
              <SwitchCamera size={compact ? 16 : 18} strokeWidth={2.3} aria-hidden="true" />
            </button>
          )}

          {/* Unified single universal Expand / Collapse (Phóng to / Thu nhỏ) button */}
          {onToggleZoom && (
            <button
              type="button"
              onClick={onToggleZoom}
              aria-label={effectiveZoomLabel}
              title={isZoomed ? "Thu nhỏ" : "Phóng to"}
              className={`ml-auto inline-flex items-center justify-center rounded-[11px] border border-sky-300/50 bg-[#185fa4] text-white shadow-sm transition-colors hover:bg-[#1e71c2] focus-visible:outline-2 focus-visible:outline-white ${ctrlBtnSize}`}
            >
              <ZoomToggleIcon zoomed={isZoomed} size={compact ? 17 : 19} />
            </button>
          )}

          {youtubeId && ready && !supported.includes(0.5) && (
            <span className="w-full text-xs text-sky-200/90">
              Video này chưa hỗ trợ 0.5×.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
