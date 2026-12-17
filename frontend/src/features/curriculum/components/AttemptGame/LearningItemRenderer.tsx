"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { RotateCcw, X } from "lucide-react";
import { TaskPresentation } from "@/domain/entities/Curriculum";
import { CurriculumMediaPlayer as VideoPlayer } from "./CurriculumMediaPlayer";
import { ZoomToggleIcon } from "../CurriculumVisuals";

export function LearningItemRenderer({
  value,
  replayToken = 0,
  hint = false,
  compact = false,
  controls = true,
  hideLabel = false,
}: {
  value: TaskPresentation;
  replayToken?: number;
  hint?: boolean;
  compact?: boolean;
  controls?: boolean;
  hideLabel?: boolean;
}) {
  const [zoom, setZoom] = useState(false);
  const [angle, setAngle] = useState(0);
  const [failedSource, setFailedSource] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!zoom) return;
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        dialog.current?.close();
        setZoom(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);

  const closeZoom = () => {
    dialog.current?.close();
    setZoom(false);
  };

  const visibleLabel = hideLabel ? undefined : value.label;

  if (
    value.missing ||
    (!value.content && !["mixed", "counting"].includes(value.type))
  ) {
    return (
      <div
        role="status"
        className="rounded-[14px] border-2 border-dashed border-[#d9a648] bg-[#fff5db] p-4 text-center text-sm font-bold text-[#794208]"
      >
        Chưa có{" "}
        {value.role === "hand_image"
          ? "ảnh bàn tay"
          : value.type === "video"
            ? "video mẫu"
            : "ảnh minh họa"}
        {visibleLabel ? ` cho ${visibleLabel}` : ""}.
      </div>
    );
  }

  if (value.type === "mixed") {
    return (
      <div className="w-full min-w-0 space-y-3">
        {value.parts?.map((p, i) => (
          <LearningItemRenderer
            key={i}
            value={p}
            compact={compact}
            controls={controls}
            hideLabel={hideLabel}
          />
        ))}
      </div>
    );
  }

  if (value.type === "text") {
    return (
      <div
        className={`flex w-full min-w-0 items-center justify-center rounded-[14px] bg-[#e5f1ff]/75 px-4 text-center ${
          compact ? "min-h-20 py-3" : "min-h-32 py-6"
        }`}
      >
        <span
          className={`${
            compact ? "text-2xl sm:text-3xl" : "text-4xl sm:text-5xl"
          } whitespace-pre-wrap break-words font-black tracking-tight text-[#103458]`}
        >
          {value.content}
        </span>
      </div>
    );
  }

  if (value.type === "counting") {
    return (
      <div
        role="img"
        aria-label={`${value.count} chấm`}
        className="mx-auto grid max-w-xs gap-2.5 rounded-[16px] bg-[#e5f1ff]/70 p-4"
        style={{
          gridTemplateColumns: `repeat(${Math.ceil(
            (value.count || 1) / (value.rows || 1),
          )},minmax(0,1fr))`,
        }}
      >
        {value.objects?.map((o) => (
          <span
            key={o.id}
            aria-hidden="true"
            className="mx-auto block h-7 w-7 rounded-full bg-gradient-to-b from-[#2f9d76] to-[#126048] shadow-[inset_0_-3px_0_#0b3e2e]"
          />
        ))}
      </div>
    );
  }

  const base = angle > 0 ? value.angles?.[angle - 1] || value : value;
  const current = hint && base.highlightVideo ? base.highlightVideo : base;
  const mediaLabel = hideLabel ? undefined : current.label || value.label;
  const hasAngles = Boolean(value.type === "video" && value.angles?.length);
  const angleLabel = angle ? "Góc chính" : "Đổi góc quay";
  const toggleAngle = () =>
    setAngle((i) => (i + 1) % ((value.angles?.length || 0) + 1));

  const renderMedia = (expanded: boolean) => {
    if (current.type === "image") {
      if (failedSource === current.content) {
        return (
          <p
            role="alert"
            className="rounded-[14px] border border-[#f3d47c] bg-[#fff0ce] p-4 text-center text-sm font-bold text-[#794208]"
          >
            Không tải được ảnh{mediaLabel ? ` ${mediaLabel}` : ""}.{" "}
            {controls && (
              <button
                type="button"
                className="ml-1 inline-flex min-h-11 items-center gap-1 font-extrabold text-[#125a9f] underline"
                onClick={() => setFailedSource("")}
              >
                <RotateCcw size={15} /> Tải lại ảnh
              </button>
            )}
          </p>
        );
      }

      return (
        <div
          className={`relative flex w-full min-w-0 items-center justify-center overflow-hidden rounded-[14px] border border-[#d6e5f3] bg-white p-2 ${
            expanded ? "min-h-[55vh]" : ""
          }`}
        >
          <Image
            unoptimized
            width={640}
            height={640}
            src={current.content!}
            alt={mediaLabel || "Tranh minh họa"}
            onError={() => setFailedSource(current.content!)}
            className={`${
              expanded ? "max-h-[68vh]" : compact ? "h-28" : "h-48 sm:h-52"
            } mx-auto w-full object-contain`}
          />
          {controls && (
            <button
              type="button"
              aria-label={
                expanded
                  ? "Thu nhỏ màn hình"
                  : `Phóng to ${visibleLabel || "học liệu"}`
              }
              title={expanded ? "Thu nhỏ" : "Phóng to"}
              onClick={() => (expanded ? closeZoom() : setZoom(true))}
              className="absolute bottom-2 right-2 inline-flex min-h-11 min-w-11 items-center justify-center rounded-[12px] border-2 border-[#c8d9e9] bg-white/95 text-[#125a9f] shadow-[0_3px_0_#d5e5f3] backdrop-blur-sm transition-colors hover:border-[#125a9f] hover:bg-[#e5f1ff] focus-visible:outline-3 focus-visible:outline-[#15478b]"
            >
              <ZoomToggleIcon zoomed={expanded} size={20} />
            </button>
          )}
        </div>
      );
    }

    return (
      <VideoPlayer
        videoUrl={current.content!}
        title={mediaLabel}
        autoPlay={false}
        showControls={controls}
        compact={compact && !expanded}
        provider="file"
        playbackRate={hint ? 0.5 : 1}
        replayToken={replayToken}
        isZoomed={expanded}
        onToggleZoom={
          controls ? () => (expanded ? closeZoom() : setZoom(true)) : undefined
        }
        zoomAriaLabel={`Phóng to ${visibleLabel || "học liệu"}`}
        hasAngles={hasAngles}
        angleAriaLabel={angleLabel}
        onSwitchAngle={hasAngles ? toggleAngle : undefined}
      />
    );
  };

  return (
    <div className="w-full min-w-0 space-y-2">
      {!zoom && renderMedia(false)}

      {hint && !base.highlightVideo && value.type === "video" && (
        <p
          role="status"
          className="rounded-xl bg-[#fff0ce] px-3 py-2 text-xs font-bold text-[#794208]"
        >
          Đang xem chậm 0.5×. Chưa có video khoanh vùng ngón tay cho mục này.
        </p>
      )}

      {zoom && (
        <dialog
          ref={dialog}
          onCancel={() => setZoom(false)}
          onClose={() => setZoom(false)}
          onClick={(e) => {
            if (e.target === dialog.current) closeZoom();
          }}
          aria-label={`Phóng to ${visibleLabel || "học liệu"}`}
          className="fixed inset-0 m-auto max-h-[92vh] w-[min(94vw,920px)] overflow-auto rounded-[22px] border-2 border-[#c8d9e9] bg-[#f4f9fe] p-4 text-[#103458] shadow-2xl backdrop:bg-[#0d2944]/75 sm:p-5"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="truncate text-lg font-black text-[#103458]">
              {visibleLabel || "Học liệu"}
            </p>
            <button
              autoFocus
              type="button"
              onClick={closeZoom}
              aria-label="Đóng phóng to"
              title="Đóng"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[12px] border-2 border-[#c8d9e9] bg-white text-[#103458] shadow-[0_3px_0_#d5e5f3] transition-colors hover:border-[#125a9f] hover:bg-[#e5f1ff] focus-visible:outline-3 focus-visible:outline-[#15478b]"
            >
              <X size={20} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
          <div>{renderMedia(true)}</div>
        </dialog>
      )}
    </div>
  );
}

export function CountingPrompt({
  value,
  countedIds,
  onCount,
  disabled,
}: {
  value: TaskPresentation;
  countedIds: string[];
  onCount: (id: string) => void;
  disabled: boolean;
}) {
  const objects = value.objects || [];
  const cols = Math.ceil(objects.length / (value.rows || 1));

  const renderObjectButton = (
    object: (typeof objects)[number],
    index: number,
  ) => {
    const counted = countedIds.indexOf(object.id);
    const isCounted = counted >= 0;
    return (
      <button
        type="button"
        key={object.id}
        aria-label={`Đếm vật ${index + 1}${isCounted ? " · đã đếm" : ""}`}
        aria-pressed={isCounted}
        disabled={disabled || isCounted}
        onClick={() => onCount(object.id)}
        style={
          value.background
            ? {
                position: "absolute",
                left: `${object.x! * 100}%`,
                top: `${object.y! * 100}%`,
                transform: "translate(-50%,-50%)",
              }
            : undefined
        }
        className={`relative min-h-12 min-w-12 rounded-[14px] border-2 p-2 transition-all focus-visible:outline-3 focus-visible:outline-[#15478b] ${
          isCounted
            ? "border-[#258767] bg-[#e1f7ea] shadow-sm"
            : "border-[#c8d9e9] bg-white/95 shadow-[0_3px_0_#d5e5f3] hover:border-[#125a9f] hover:bg-[#e5f1ff]"
        }`}
      >
        {!value.background && (
          <LearningItemRenderer
            value={object.presentation}
            compact
            controls={false}
          />
        )}
        {isCounted && (
          <span className="absolute -right-1.5 -top-1.5 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#126048] text-sm font-black text-white shadow animate-cur-pop">
            {counted + 1}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="space-y-3 rounded-[18px] border-2 border-[#dce9f6] bg-[#f4f9fe] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-extrabold text-[#103458]">
          ☝ Chạm từng vật để đếm. Mỗi vật chỉ được tính một lần.
        </p>
        <p
          role="status"
          aria-label="Tiến độ đếm"
          className="inline-flex items-center gap-1.5 rounded-full bg-[#125a9f] px-3.5 py-1 text-sm font-black text-white"
        >
          Đã đếm: {countedIds.length}
        </p>
      </div>
      <div
        className={value.background ? "relative" : "grid gap-2.5"}
        style={
          value.background
            ? undefined
            : { gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }
        }
      >
        {value.background && <LearningItemRenderer value={value.background} />}
        {objects.map(renderObjectButton)}
      </div>
    </div>
  );
}
