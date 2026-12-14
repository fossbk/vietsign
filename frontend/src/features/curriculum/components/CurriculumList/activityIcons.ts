export const CURRICULUM_ACTIVITY_ICONS = {
  flipCard: "/images/curriculum-icons/01-lat-the.webp",
  lineMatching: "/images/curriculum-icons/02-noi-ki-hieu.webp",
  imageToSignQuiz: "/images/curriculum-icons/03-xem-hinh-chon-ki-hieu.webp",
  videoToPictureQuiz: "/images/curriculum-icons/04-xem-video-chon-the-tranh.webp",
  videoToPhotoQuiz: "/images/curriculum-icons/04-xem-video-chon-hinh-anh.webp",
  signToTextQuiz: "/images/curriculum-icons/05-chon-the-chu.webp",
  videoPractice: "/images/curriculum-icons/06-lam-ki-hieu.webp",
  jigsawPuzzle: "/images/curriculum-icons/07-ghep-hinh.webp",
  memoryCard: "/images/curriculum-icons/08-lat-the-tim-cap.webp",
  bucketDrop: "/images/curriculum-icons/09-tha-hinh-gio.webp",
  tripleMatch: "/images/curriculum-icons/10-ghep-anh-video-tu.webp",
  writeWord: "/images/curriculum-icons/11-viet-tu.webp",
} as const;

/**
 * Explicit mapping for Lessons 1-5 (L1.BT.01 - L1.BT.05) following
 * "QUY ƯỚC BIỂU TƯỢNG HOẠT ĐỘNG".
 * Note: SequenceOrderGame activities (L1.BT.03.T05, L1.BT.04.T04, L1.BT.04.T05)
 * do not have a dedicated image in the folder yet and intentionally fall back
 * to a styled circular icon.
 */
const ACTIVITY_CODE_ICON_MAP: Record<string, string | null> = {
  // Bài 1: A a, B b, \ (thanh huyền)
  "L1.BT.01.T01": CURRICULUM_ACTIVITY_ICONS.flipCard,
  "L1.BT.01.T02": CURRICULUM_ACTIVITY_ICONS.lineMatching,
  "L1.BT.01.T03": CURRICULUM_ACTIVITY_ICONS.imageToSignQuiz,
  "L1.BT.01.T04": CURRICULUM_ACTIVITY_ICONS.videoToPictureQuiz,
  "L1.BT.01.T05": CURRICULUM_ACTIVITY_ICONS.signToTextQuiz,
  "L1.BT.01.T06": CURRICULUM_ACTIVITY_ICONS.videoPractice,

  // Bài 2: C c, E e, Ê ê, / (thanh sắc)
  "L1.BT.02.T01": CURRICULUM_ACTIVITY_ICONS.flipCard,
  "L1.BT.02.T02": CURRICULUM_ACTIVITY_ICONS.lineMatching,
  "L1.BT.02.T03": CURRICULUM_ACTIVITY_ICONS.jigsawPuzzle,
  "L1.BT.02.T04": CURRICULUM_ACTIVITY_ICONS.signToTextQuiz,
  "L1.BT.02.T05": CURRICULUM_ACTIVITY_ICONS.bucketDrop,
  "L1.BT.02.T06": CURRICULUM_ACTIVITY_ICONS.memoryCard,
  "L1.BT.02.T07": CURRICULUM_ACTIVITY_ICONS.videoPractice,

  // Bài 3: Số 1, 2, 3, 4, 5
  "L1.BT.03.T01": CURRICULUM_ACTIVITY_ICONS.flipCard,
  "L1.BT.03.T02": CURRICULUM_ACTIVITY_ICONS.imageToSignQuiz,
  "L1.BT.03.T03": CURRICULUM_ACTIVITY_ICONS.lineMatching,
  "L1.BT.03.T04": CURRICULUM_ACTIVITY_ICONS.jigsawPuzzle,
  "L1.BT.03.T05": null,
  "L1.BT.03.T06": CURRICULUM_ACTIVITY_ICONS.videoPractice,

  // Bài 4: Số 6, 7, 8, 9, 10
  "L1.BT.04.T01": CURRICULUM_ACTIVITY_ICONS.flipCard,
  "L1.BT.04.T02": CURRICULUM_ACTIVITY_ICONS.videoToPhotoQuiz,
  "L1.BT.04.T03": CURRICULUM_ACTIVITY_ICONS.imageToSignQuiz,
  "L1.BT.04.T04": null,
  "L1.BT.04.T05": null,
  "L1.BT.04.T06": CURRICULUM_ACTIVITY_ICONS.memoryCard,
  "L1.BT.04.T07": CURRICULUM_ACTIVITY_ICONS.videoPractice,

  // Bài 5: o, ô, ? (thanh hỏi)
  "L1.BT.05.T01": CURRICULUM_ACTIVITY_ICONS.flipCard,
  "L1.BT.05.T02": CURRICULUM_ACTIVITY_ICONS.lineMatching,
  "L1.BT.05.T03": CURRICULUM_ACTIVITY_ICONS.lineMatching,
  "L1.BT.05.T04": CURRICULUM_ACTIVITY_ICONS.signToTextQuiz,
  "L1.BT.05.T05": CURRICULUM_ACTIVITY_ICONS.jigsawPuzzle,
  "L1.BT.05.T06": CURRICULUM_ACTIVITY_ICONS.bucketDrop,
  "L1.BT.05.T07": CURRICULUM_ACTIVITY_ICONS.videoPractice,
};

export function getCurriculumActivityIcon(
  activityCode?: string | null,
  gameType?: string | null,
  title?: string | null
): string | null {
  if (activityCode && Object.prototype.hasOwnProperty.call(ACTIVITY_CODE_ICON_MAP, activityCode)) {
    return ACTIVITY_CODE_ICON_MAP[activityCode];
  }

  const normalizedTitle = (title || "").toLowerCase();
  switch (gameType) {
    case "FlipCardViewer":
      return CURRICULUM_ACTIVITY_ICONS.flipCard;
    case "LineMatchingGame":
      return CURRICULUM_ACTIVITY_ICONS.lineMatching;
    case "JigsawPuzzleGame":
      return CURRICULUM_ACTIVITY_ICONS.jigsawPuzzle;
    case "MemoryCardGame":
      return CURRICULUM_ACTIVITY_ICONS.memoryCard;
    case "BucketDropGame":
      return CURRICULUM_ACTIVITY_ICONS.bucketDrop;
    case "VideoPracticeRecorder":
      return CURRICULUM_ACTIVITY_ICONS.videoPractice;
    case "ChoiceQuizGame":
      if (normalizedTitle.includes("thẻ chữ") || normalizedTitle.includes("chọn chữ")) {
        return CURRICULUM_ACTIVITY_ICONS.signToTextQuiz;
      }
      if (normalizedTitle.includes("thẻ tranh")) {
        return CURRICULUM_ACTIVITY_ICONS.videoToPictureQuiz;
      }
      if (normalizedTitle.includes("video") || normalizedTitle.includes("phân biệt")) {
        return CURRICULUM_ACTIVITY_ICONS.videoToPhotoQuiz;
      }
      return CURRICULUM_ACTIVITY_ICONS.imageToSignQuiz;
    default:
      return null;
  }
}
