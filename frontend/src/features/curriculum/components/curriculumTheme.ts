export type CurriculumStepIcon =
  | "tap"
  | "video"
  | "hand"
  | "pair"
  | "choose"
  | "card"
  | "puzzle"
  | "basket"
  | "order"
  | "camera"
  | "flip";

export interface CurriculumStepSpec {
  icon: CurriculumStepIcon;
  label: string;
  hint: string;
}

export interface GameTypeTheme {
  label: string;
  shortLabel: string;
  tintBg: string;
  tintBorder: string;
  accentText: string;
  badgeBg: string;
  steps: CurriculumStepSpec[];
}

export const GAME_TYPE_THEMES: Record<string, GameTypeTheme> = {
  FlipCardViewer: {
    label: "Thẻ lật thông minh",
    shortLabel: "Lật thẻ",
    tintBg: "bg-[#e3f0ff]",
    tintBorder: "border-[#b9d7fb]",
    accentText: "text-[#12599f]",
    badgeBg: "bg-[#d1e6ff] text-[#103458]",
    steps: [
      { icon: "tap", label: "Chạm thẻ", hint: "Chạm biểu tượng lật để mở thẻ" },
      { icon: "video", label: "Xem video", hint: "Quan sát video mẫu thật kỹ" },
      { icon: "hand", label: "Làm ký hiệu", hint: "Tập làm theo mẫu rồi lật thẻ tiếp" },
    ],
  },
  LineMatchingGame: {
    label: "Nối ký hiệu - từ",
    shortLabel: "Nối cặp",
    tintBg: "bg-[#dcf7e9]",
    tintBorder: "border-[#a5e6c6]",
    accentText: "text-[#14654e]",
    badgeBg: "bg-[#c3f0d9] text-[#104938]",
    steps: [
      { icon: "tap", label: "Chạm thẻ", hint: "Chọn một thẻ ở cột bên trái" },
      { icon: "video", label: "Xem mẫu", hint: "Quan sát hình ảnh hoặc video ký hiệu" },
      { icon: "pair", label: "Nối hai thẻ", hint: "Chạm thẻ tương ứng bên phải để nối" },
    ],
  },
  ChoiceQuizGame: {
    label: "Trắc nghiệm ký hiệu",
    shortLabel: "Chọn đáp án",
    tintBg: "bg-[#fff0c4]",
    tintBorder: "border-[#f3d47c]",
    accentText: "text-[#895209]",
    badgeBg: "bg-[#fde59f] text-[#5e3704]",
    steps: [
      { icon: "card", label: "Xem thẻ", hint: "Quan sát đề bài hoặc video mẫu" },
      { icon: "choose", label: "Chọn một thẻ", hint: "Chạm vào đáp án đúng rồi kiểm tra" },
    ],
  },
  JigsawPuzzleGame: {
    label: "Ghép hình ký hiệu",
    shortLabel: "Ghép mảnh",
    tintBg: "bg-[#e9e3fd]",
    tintBorder: "border-[#cbbcf9]",
    accentText: "text-[#543a9a]",
    badgeBg: "bg-[#dbd0fc] text-[#3c2773]",
    steps: [
      { icon: "puzzle", label: "Chọn mảnh", hint: "Chọn hoặc kéo một mảnh bên trái" },
      { icon: "pair", label: "Ghép cặp", hint: "Thả hoặc chạm vào mảnh tương ứng" },
    ],
  },
  BucketDropGame: {
    label: "Kéo thả vào giỏ",
    shortLabel: "Thả giỏ",
    tintBg: "bg-[#ffedd5]",
    tintBorder: "border-[#f7c894]",
    accentText: "text-[#9a3412]",
    badgeBg: "bg-[#fed7aa] text-[#6c230a]",
    steps: [
      { icon: "card", label: "Xem thẻ", hint: "Xem ký hiệu trên thẻ hiện tại" },
      { icon: "basket", label: "Thả vào giỏ", hint: "Kéo thẻ hoặc chạm giỏ đúng" },
    ],
  },
  MemoryCardGame: {
    label: "Lật thẻ tìm cặp",
    shortLabel: "Tìm cặp",
    tintBg: "bg-[#ffe7f0]",
    tintBorder: "border-[#f5bed4]",
    accentText: "text-[#943e62]",
    badgeBg: "bg-[#fbd1e2] text-[#6d2946]",
    steps: [
      { icon: "flip", label: "Lật thẻ 1", hint: "Chạm để mở thẻ đầu tiên" },
      { icon: "flip", label: "Lật thẻ 2", hint: "Mở thêm thẻ thứ hai để tìm cặp giống" },
    ],
  },
  SequenceOrderGame: {
    label: "Sắp xếp theo thứ tự",
    shortLabel: "Xếp thứ tự",
    tintBg: "bg-[#e0e7ff]",
    tintBorder: "border-[#b8c7fc]",
    accentText: "text-[#3730a3]",
    badgeBg: "bg-[#ccd7fe] text-[#262075]",
    steps: [
      { icon: "card", label: "Xem thẻ", hint: "Quan sát các thẻ cần sắp xếp" },
      { icon: "order", label: "Đặt vào ô", hint: "Chạm hoặc kéo thẻ vào đúng thứ tự" },
    ],
  },
  VideoPracticeRecorder: {
    label: "Quay video thực hành",
    shortLabel: "Tự làm ký hiệu",
    tintBg: "bg-[#e0f5fc]",
    tintBorder: "border-[#a8e1f5]",
    accentText: "text-[#156176]",
    badgeBg: "bg-[#c5ecfa] text-[#0d4454]",
    steps: [
      { icon: "card", label: "Xem thẻ", hint: "Xem ký hiệu cần thực hành" },
      { icon: "hand", label: "Làm ký hiệu", hint: "Tập thực hiện rõ tay trước camera" },
      { icon: "camera", label: "Quay video", hint: "Quay và nộp clip thực hành" },
    ],
  },
};

export function getGameTypeTheme(gameType: string): GameTypeTheme {
  return (
    GAME_TYPE_THEMES[gameType] || {
      label: gameType,
      shortLabel: "Hoạt động",
      tintBg: "bg-[#e3f0ff]",
      tintBorder: "border-[#b9d7fb]",
      accentText: "text-[#12599f]",
      badgeBg: "bg-[#d1e6ff] text-[#103458]",
      steps: [
        { icon: "card", label: "Xem mẫu", hint: "Quan sát học liệu" },
        { icon: "choose", label: "Thực hành", hint: "Tương tác để hoàn thành" },
      ],
    }
  );
}

/** Shared tactile button classes matching the demo's chunky kid-friendly aesthetic */
export const curBtnBase =
  "inline-flex items-center justify-center gap-2 min-h-12 rounded-[13px] border-2 px-4 py-2.5 text-sm sm:text-base font-extrabold transition-all select-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#15478b] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none";

export const curBtnSecondary = `${curBtnBase} border-[#c8d9e9] bg-white text-[#103458] shadow-[0_3px_0_#d5e5f3] hover:bg-[#f2f8ff] hover:border-[#8cb5de] active:translate-y-[1px]`;

export const curBtnPrimary = `${curBtnBase} border-[#0f4d8a] bg-[#125a9f] text-white shadow-[inset_0_-4px_0_#0b3e72] hover:bg-[#0f4f8d] active:translate-y-[1px]`;

export const curBtnSuccess = `${curBtnBase} border-[#1d6e53] bg-[#126048] text-white shadow-[inset_0_-4px_0_#0c4332] hover:bg-[#0f523d] active:translate-y-[1px]`;

export const curBtnHero = `${curBtnBase} border-[#d9a43d] bg-[#ffdf90] text-[#3d2a10] shadow-[inset_0_-4px_0_#eab451] hover:bg-[#ffe8ac] active:translate-y-[1px]`;

export const curBtnDanger = `${curBtnBase} border-[#d6949e] bg-[#fff0f1] text-[#8b2332] shadow-[0_3px_0_#f0cdd2] hover:bg-[#ffe3e6] active:translate-y-[1px]`;
