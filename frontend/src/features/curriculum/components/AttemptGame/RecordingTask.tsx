"use client";

import { useEffect, useRef, useState } from "react";
import { Check, FolderOpen, Square, Trash2, Video } from "lucide-react";
import Model, {
  AttemptTask,
  RecordingSubmission,
} from "@/domain/entities/Curriculum";
import { resolveApiUrl } from "@/core/config/api";
import { Send } from "./GameViews";
import { errorMessage } from "./useCurriculumAttempt";
import { CurriculumMediaPlayer as VideoPlayer } from "./CurriculumMediaPlayer";
import {
  draftKey,
  readDraft,
  saveDraft,
  removeDraft,
  RecordingDraft,
} from "./recordingDrafts";
import {
  curBtnDanger,
  curBtnPrimary,
  curBtnSecondary,
  curBtnSuccess,
} from "../curriculumTheme";
import { ReactionFace } from "../CurriculumVisuals";

function formatByteLimit(bytes: number) {
  if (bytes >= 1024 * 1024) {
    return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
  }
  return `${Math.max(1, Math.floor(bytes / 1024))} KB`;
}

export function SubmittedRecording({
  attemptId,
  submission,
}: {
  attemptId: string;
  submission?: RecordingSubmission;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  if (!submission?.uploadId) return null;

  return (
    <div className="space-y-3 rounded-[16px] border-2 border-[#258767] bg-[#e1f7ea] p-4 text-[#126048]">
      <div className="flex items-center gap-2.5">
        <ReactionFace mood="smile" size={32} animated={false} />
        <p role="status" className="text-sm font-black">
          {submission.status === "pending_review"
            ? "Chờ nhận xét"
            : "Đã nộp video"}{" "}
          · Bản {submission.revision}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {submission.history.map((h) => (
          <button
            type="button"
            key={h.uploadId}
            className={curBtnSecondary}
            onClick={() => {
              setError("");
              void Model.getRecordingVideoTicket(attemptId, h.uploadId)
                .then((v) => setUrl(resolveApiUrl(v.url)))
                .catch((e) => setError(errorMessage(e)));
            }}
          >
            Xem video bản {h.revision}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm font-bold text-[#8b2332]">
          {error}
        </p>
      )}
      {url && (
        <VideoPlayer
          key={url}
          videoUrl={url}
          title={`Video đã nộp cho ${submission.label}`}
          provider="file"
          autoPlay={false}
          loop={false}
        />
      )}
    </div>
  );
}

export function RecordingTask({
  attemptId,
  task,
  disabled,
  fixture,
  send,
  submission,
}: {
  attemptId: string;
  task: AttemptTask;
  disabled: boolean;
  fixture: boolean;
  send: Send;
  submission?: RecordingSubmission;
}) {
  const [draft, setDraft] = useState<RecordingDraft | null>(null);
  const [url, setUrl] = useState("");
  const [recording, setRecording] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [restoring, setRestoring] = useState(!fixture);
  const [saving, setSaving] = useState(false);

  const live = useRef<HTMLVideoElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const active = useRef(true);
  const lock = useRef(false);
  const current = useRef<RecordingDraft | null>(null);

  const maxSeconds = Math.min(task.recording?.maxSeconds || 30, 120);
  const maxBytes = Math.min(task.recording?.maxBytes || 10485760, 10485760);
  const limitLabel = formatByteLimit(maxBytes);
  const stopLivePreview = () => {
    if (live.current) live.current.srcObject = null;
  };

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (timer.current) clearInterval(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((t) => t.stop());
      stopLivePreview();
    };
  }, []);

  useEffect(() => {
    if (fixture) return;
    let mounted = true;
    void readDraft(attemptId, task.id)
      .then(async (d) => {
        const storedId = d?.uploadedId || d?.uploadRequestId;
        if (d && submission?.history.some((h) => h.uploadId === storedId)) {
          await removeDraft(attemptId, task.id);
          d = undefined;
        }
        if (mounted) {
          current.current = d || null;
          setDraft(d || null);
        }
      })
      .catch(() => {
        if (mounted) {
          setError(
            "Không đọc được bộ nhớ video nháp. Hãy kiểm tra quyền lưu trữ của trình duyệt.",
          );
        }
      })
      .finally(() => {
        if (mounted) setRestoring(false);
      });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attemptId, task.id, fixture, submission?.uploadId]);

  useEffect(() => {
    if (!draft) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(draft.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [draft]);

  const persist = async (d: RecordingDraft) => {
    current.current = d;
    if (active.current) {
      setDraft(d);
      setSaving(true);
    }
    try {
      if (!fixture) await saveDraft(d);
    } catch {
      if (active.current) {
        setError(
          "Chưa lưu được video nháp trên thiết bị. Hãy giữ trang này mở và thử nộp lại.",
        );
      }
    } finally {
      if (active.current) setSaving(false);
    }
  };

  const discard = async () => {
    if (!fixture) await removeDraft(attemptId, task.id);
    current.current = null;
    setDraft(null);
    setError("");
  };

  const selectFile = (file: File) => {
    setError("");
    if (!file.size) {
      setError("Video trống. Hãy chọn tệp khác.");
      return;
    }
    if (file.size > maxBytes) {
      setError(
        `Video quá lớn. Giới hạn ${limitLabel}, hãy chọn video nhỏ hơn.`,
      );
      return;
    }
    void persist({
      key: draftKey(attemptId, task.id),
      attemptId,
      taskId: task.id,
      uploadRequestId: crypto.randomUUID(),
      replacesUploadId: submission?.uploadId || undefined,
      blob: file,
      createdAt: Date.now(),
    });
  };

  const start = async () => {
    if (lock.current) return;
    lock.current = true;
    setOpening(true);
    setError("");
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        throw new Error(
          "Trình duyệt này chưa hỗ trợ quay video. Bạn có thể chọn tệp video có sẵn từ thiết bị.",
        );
      }
      const s = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      if (!active.current) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = s;
      if (live.current) live.current.srcObject = s;
      const mime = [
        "video/webm;codecs=vp8",
        "video/webm",
        "video/mp4",
      ].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(s, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: 250000,
      });
      recorder.current = r;
      const chunks: Blob[] = [];
      let totalBytes = 0;
      r.ondataavailable = (e) => {
        if (e.data.size) {
          chunks.push(e.data);
          totalBytes += e.data.size;
          if (totalBytes >= maxBytes && r.state === "recording") r.stop();
        }
      };
      r.onstop = () => {
        s.getTracks().forEach((t) => t.stop());
        stopLivePreview();
        if (timer.current) clearInterval(timer.current);
        if (active.current) {
          setRecording(false);
          const blob = new Blob(chunks, { type: r.mimeType });
          if (!blob.size) {
            setError("Video trống. Hãy quay lại.");
            return;
          }
          void persist({
            key: draftKey(attemptId, task.id),
            attemptId,
            taskId: task.id,
            uploadRequestId: crypto.randomUUID(),
            replacesUploadId: submission?.uploadId || undefined,
            blob,
            createdAt: Date.now(),
          });
        }
      };
      r.onerror = () => {
        s.getTracks().forEach((t) => t.stop());
        stopLivePreview();
        if (timer.current) clearInterval(timer.current);
        if (active.current) {
          setRecording(false);
          setError("Không quay được video. Hãy thử lại.");
        }
      };
      r.start(250);
      setSeconds(0);
      setRecording(true);
      const started = Date.now();
      timer.current = setInterval(() => {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        if (active.current) setSeconds(elapsed);
        if (elapsed >= maxSeconds && r.state === "recording") r.stop();
      }, 250);
    } catch (e) {
      stream.current?.getTracks().forEach((t) => t.stop());
      stopLivePreview();
      if (active.current) setError(errorMessage(e));
    } finally {
      lock.current = false;
      if (active.current) setOpening(false);
    }
  };

  const upload = async () => {
    let d = current.current;
    if (!d || lock.current) return;
    lock.current = true;
    setUploading(true);
    setError("");
    try {
      if (d.blob.size > maxBytes) {
        throw new Error(`Video quá lớn. Giới hạn ${limitLabel}, hãy quay lại.`);
      }
      if (!d.uploadedId) {
        const result = await Model.uploadAttemptVideo(
          attemptId,
          task.id,
          new File(
            [d.blob],
            d.blob.type.includes("mp4") ? "practice.mp4" : "practice.webm",
            { type: d.blob.type },
          ),
          d.uploadRequestId,
        );
        d = { ...d, uploadedId: result.uploadId };
        await persist(d);
      }
      if (active.current) {
        const feedback = await send(task, {
          uploadId: d.uploadedId,
          replacesUploadId: d.replacesUploadId,
        });
        if (feedback) {
          await discard();
        }
      }
    } catch (e) {
      if (active.current) setError(errorMessage(e));
    } finally {
      lock.current = false;
      if (active.current) setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-black text-[#103458]">
          Mục tiêu quay: {task.label || task.id}
        </p>
        <p className="text-xs font-bold text-[#3d526a]">
          Quay tối đa {maxSeconds} giây · tối đa {limitLabel}.
        </p>
      </div>

      <SubmittedRecording attemptId={attemptId} submission={submission} />

      {restoring && (
        <p role="status" className="text-sm font-bold text-[#3d526a]">
          Đang khôi phục video nháp…
        </p>
      )}

      <div
        className={
          recording || opening
            ? "relative overflow-hidden rounded-[16px] border-2 border-[#163d66] bg-[#0e2238]"
            : "hidden"
        }
      >
        <video
          ref={live}
          title="Camera xem trước"
          autoPlay
          muted
          playsInline
          className="aspect-video w-full object-contain"
        />
        {recording && (
          <p
            role="status"
            className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full border border-[#d6949e] bg-[#fff0f1]/95 px-3 py-1 text-xs font-black text-[#8b2332] shadow"
          >
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#be3545]" />
            <span>Đang quay {seconds} giây</span>
          </p>
        )}
      </div>

      {url && !recording && (
        <VideoPlayer
          title={`Video đã quay cho ${task.label || task.id}`}
          videoUrl={url}
          autoPlay={false}
          loop={false}
          provider="file"
        />
      )}

      {draft && !recording && !fixture && (
        <p
          role="status"
          className="rounded-xl border border-[#f3d47c] bg-[#fff0ce] px-3.5 py-2 text-sm font-bold text-[#794208]"
        >
          {saving
            ? "Đang lưu video nháp…"
            : draft.uploadedId
              ? "Video đã tải lên, chưa ghi nhận nộp mục."
              : "Có video nháp trên thiết bị, chưa nộp."}
        </p>
      )}

      {submission?.uploadId && !draft && (
        <p className="text-xs font-bold text-[#3d526a]">
          Bạn có thể quay bản thay thế trước khi lưu kết quả hoạt động. Bản cũ
          vẫn được giữ.
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-[#d6949e] bg-[#fff0f1] px-3.5 py-2 text-sm font-bold text-[#8b2332]"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={recording ? curBtnDanger : curBtnPrimary}
          disabled={disabled || opening || uploading || restoring || saving}
          onClick={() => {
            if (recording) recorder.current?.stop();
            else void start();
          }}
        >
          {recording ? (
            <Square size={16} className="fill-current" aria-hidden="true" />
          ) : (
            <Video size={18} aria-hidden="true" />
          )}
          <span>
            {opening
              ? "Đang mở camera…"
              : recording
                ? "Dừng quay"
                : draft || submission?.uploadId
                  ? "Quay lại mục này"
                  : "Quay video"}
          </span>
        </button>

        {!recording && (
          <label className={`${curBtnSecondary} cursor-pointer`}>
            <FolderOpen size={17} aria-hidden="true" />
            <span>Hoặc chọn tệp video</span>
            <input
              aria-label={`Video cho ${task.label || task.id}`}
              type="file"
              accept="video/webm,video/mp4"
              className="sr-only"
              disabled={disabled || opening || uploading || restoring || saving}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) selectFile(file);
                e.target.value = "";
              }}
            />
          </label>
        )}

        {draft && !recording && (
          <>
            <button
              type="button"
              className={curBtnSuccess}
              disabled={disabled || opening || uploading || saving}
              onClick={() => void upload()}
            >
              <Check size={18} strokeWidth={3} aria-hidden="true" />
              <span>
                {uploading
                  ? "Đang tải…"
                  : submission?.uploadId
                    ? "Nộp video thay thế"
                    : "Nộp video cho mục này"}
              </span>
            </button>
            <button
              type="button"
              className={curBtnSecondary}
              disabled={uploading || disabled || saving}
              onClick={() =>
                void discard().catch((e) => setError(errorMessage(e)))
              }
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>Bỏ video nháp của mục này</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
