// Phase 1 mock data: plausible, Vietnamese, intentionally not "too clean"
// (9.4 hours, 42% accuracy). Dates are computed relative to today so the
// prototype always shows fresh deadlines. Nothing here persists.

import type { DataProvider, LibraryDocumentUploadInput } from "../data-provider";
import type { AnalysisResult, FlashcardsResult, LessonResult, QuizResult } from "../ai/schemas";
import { deriveGaps } from "../gaps";
import { scoreFocus } from "../focus";
import { DASHBOARD_DEADLINE_WINDOW_DAYS, courseTimeZone, dashboardSchedule } from "../milestones";
import {
  XP_PER_SESSION_KIND,
  XP_PER_SOURCE,
  dayIsoOf,
  deriveAchievements,
  levelFromXp,
  startOfLocalWeek,
  streakFromSessionDays,
  xpEventKey,
} from "../gamification";
import {
  DOWNLOAD_CREDITS_CAP,
  levelUpBundleFor,
  pendingDownloadGrants,
  weeklyDripFor,
} from "../library-wallet";
import { daysUntil as daysLeft } from "../dates";
import { docxExcerpt, textExcerpt } from "../library-excerpt";
import { LESSON_READ_MIN_MS, minutesFromElapsed } from "../sessions";
import { studyPlanDay } from "../study-plan";
import { LIBRARY_UPLOAD_DAILY_CAP, MAX_MATERIAL_BYTES, MAX_PRIVATE_STORAGE_BYTES, QUIZ_QUESTION_LIMIT, TUTOR_CONVERSATION_CAP } from "../constants";
import { PrivateStorageError } from "../private-storage";
import type {
  Course,
  DashboardData,
  DayHours,
  DownloadWalletInfo,
  Flashcard,
  KnowledgeGap,
  Lesson,
  LibraryDocumentCard,
  LibraryDocumentDetail,
  LibraryDocumentFilter,
  LibraryDocumentPaging,
  LibraryDownloadResult,
  Material,
  MaterialAnalysis,
  Profile,
  QuizAttempt,
  ProgressData,
  Quiz,
  ReviewSuggestion,
  School,
  SessionKind,
  Subject,
  SrsRating,
  StudyPlanEntry,
  StudyPlanInput,
  StudyPlanTarget,
  StudySession,
  Task,
  TaskInput,
  TutorConversation,
  TutorConversationList,
  TutorConversationTurn,
  XpSource,
} from "../types";

const WEEKDAY_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

function isoDate(daysFromToday: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysFromToday);
  return d.toISOString();
}

function todayLabel(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return WEEKDAY_LABELS[d.getDay()];
}

// ---------- Courses ----------

const courses: Course[] = [
  {
    id: "course-calc2",
    name: "Giải tích 2",
    code: "MI2021",
    color: "primary",
    goal: "Điểm A (8.5 trở lên)",
    milestones: [{ id: "exam-calc2", name: null, dueAt: isoDate(5) }],
    description: "Chuỗi số, hàm nhiều biến, tích phân bội và ứng dụng.",
  },
  {
    id: "course-dsa",
    name: "Cấu trúc dữ liệu và thuật toán",
    code: "IT3100",
    color: "amber",
    goal: "Hoàn thành 80% bài tập",
    milestones: [{ id: "exam-dsa", name: null, dueAt: isoDate(12) }],
    description: "Danh sách, cây, đồ thị, chiến lược thiết kế thuật toán.",
  },
  {
    id: "course-marx",
    name: "Triết học Mác-Lênin",
    code: "SS1013",
    color: "green",
    goal: "Đạt 65% trở lên",
    milestones: [{ id: "exam-marx", name: null, dueAt: isoDate(21) }],
    description: "Chủ nghĩa duy vật biện chứng và duy vật lịch sử.",
  },
  {
    id: "course-prob",
    name: "Xác suất thống kê",
    code: "MI2020",
    color: "primary",
    goal: "Không rớt giữa kỳ",
    milestones: [{ id: "exam-prob", name: null, dueAt: isoDate(9) }],
    description: "Biến ngẫu nhiên, phân phối, ước lượng và kiểm định.",
  },
];

// ---------- Materials ----------

const materials: Material[] = [
  {
    id: "mat-c1-ch1",
    courseId: "course-calc2",
    name: "Giáo trình chương 1: Chuỗi số",
    type: "pdf",
    status: "analyzed",
    pages: 24,
    uploadedAt: isoDate(-3),
  },
  {
    id: "mat-c1-ch4",
    courseId: "course-calc2",
    name: "Slide chương 4: Hàm nhiều biến",
    type: "pdf",
    status: "analyzed",
    pages: 31,
    uploadedAt: isoDate(-6),
  },
  {
    id: "mat-c1-notes",
    courseId: "course-calc2",
    name: "Ghi chú ôn thi giữa kỳ",
    type: "txt",
    status: "error",
    wordCount: 1840,
    uploadedAt: isoDate(-1),
    errorMessage: "Tệp mã hóa không đọc được, vui lòng tải lên bản khác.",
  },
  {
    id: "mat-c2-graph",
    courseId: "course-dsa",
    name: "Bài giảng cây và đồ thị",
    type: "docx",
    status: "analyzed",
    pages: 18,
    uploadedAt: isoDate(-4),
  },
  {
    id: "mat-c2-paste",
    courseId: "course-dsa",
    name: "Tóm tắt độ phức tạp (dán văn bản)",
    type: "paste",
    status: "analyzed",
    wordCount: 960,
    uploadedAt: isoDate(-2),
  },
  {
    id: "mat-c3-ch1",
    courseId: "course-marx",
    name: "Giáo trình chương 1: Vật chất và ý thức",
    type: "pdf",
    status: "processing",
    pages: 15,
    uploadedAt: isoDate(0),
  },
  {
    id: "mat-c4-paste",
    courseId: "course-prob",
    name: "Đề cương giữa kỳ (dán văn bản)",
    type: "paste",
    status: "pending",
    wordCount: 2310,
    uploadedAt: isoDate(0),
  },
];

// ---------- Material analyses (mock AI output, Vietnamese) ----------

/** Canned analysis the mock "AI" returns for any material, flavored by name. */
export function mockCannedAnalysis(name: string): AnalysisResult {
  return {
    summary: `Bản phân tích (mẫu) cho tài liệu "${name}". Tài liệu trình bày các nội dung chính kèm ví dụ minh họa, phù hợp để ôn tập trước kỳ thi.`,
    topics: ["Khái niệm nền tảng", "Ví dụ và bài tập mẫu", "Điểm cần nhớ khi thi"],
    keyConcepts: ["Định nghĩa cốt lõi của chủ đề", "Công thức hoặc quy tắc cần thuộc", "Lỗi thường gặp khi làm bài"],
    keywords: ["ôn tập", "tổng hợp", name.slice(0, 24)],
    reviewQuestions: [
      "Nêu khái niệm chính mà tài liệu giới thiệu?",
      "Cho một ví dụ áp dụng nội dung của tài liệu.",
      "Điểm nào dễ nhầm nhất trong tài liệu?",
    ],
  };
}

/** Canned lesson the mock "AI" builds from a material name, Vietnamese. */
export function mockCannedLesson(name: string): LessonResult {
  return {
    title: `Bài học: ${name.slice(0, 40)}`,
    summary: "Bài học (mẫu) được tạo từ phân tích tài liệu, gồm các mục chính kèm ý cần nhớ.",
    estimatedMinutes: 25,
    sections: [
      {
        heading: "Khái niệm nền tảng",
        paragraphs: [
          "Mục này tóm lược các khái niệm cốt lõi mà tài liệu giới thiệu, kèm định nghĩa ngắn gọn dễ nhớ.",
          "Hãy đọc kỹ từng định nghĩa và đối chiếu với ví dụ ở mục sau.",
        ],
        keyPoints: ["Nắm định nghĩa trước khi làm bài", "Ghi chú lại bằng từ ngữ của bạn"],
      },
      {
        heading: "Ví dụ và cách áp dụng",
        paragraphs: [
          "Ví dụ minh họa cách áp dụng khái niệm vào bài tập điển hình của môn học.",
          "Làm lại ví dụ bằng tay để nhớ các bước biến đổi.",
        ],
        keyPoints: ["Làm lại ví dụ bằng tay", "Chú ý các bước biến đổi"],
      },
      {
        heading: "Điểm cần nhớ khi thi",
        paragraphs: [
          "Tổng hợp các lỗi thường gặp và điểm hay ra đề dựa trên nội dung tài liệu.",
        ],
        keyPoints: ["Ôn lại các ý chính trước khi thi", "Tránh lỗi thường gặp đã nêu"],
      },
    ],
  };
}

/** Canned flashcards the mock "AI" returns for a lesson, Vietnamese. */
export function mockCannedFlashcards(lessonTitle: string): FlashcardsResult {
  return {
    cards: [
      { front: `Bài học "${lessonTitle.slice(0, 30)}" nói về điều gì?`, back: "Tóm lược các khái niệm chính của tài liệu.", topic: "Khái niệm nền tảng" },
      { front: "Ý chính cần nhớ thứ nhất là gì?", back: "Nắm định nghĩa trước khi làm bài.", topic: "Khái niệm nền tảng" },
      { front: "Làm cách nào để nhớ ví dụ minh họa?", back: "Làm lại ví dụ bằng tay theo từng bước.", topic: "Ví dụ và cách áp dụng" },
      { front: "Điểm nào dễ nhầm khi thi?", back: "Bỏ qua các bước biến đổi trung gian.", topic: "Ví dụ và cách áp dụng" },
      { front: "Ôn gì ngay trước kỳ thi?", back: "Đọc lại các ý chính và tránh lỗi thường gặp.", topic: "Điểm cần nhớ khi thi" },
    ],
  };
}

/** Canned quiz the mock "AI" returns for a lesson, Vietnamese, ids assigned on write. */
export function mockCannedQuiz(lessonTitle: string): QuizResult {
  return {
    title: `Kiểm tra: ${lessonTitle.slice(0, 36)}`,
    questions: [
      {
        type: "mcq",
        prompt: "Nội dung chính của bài học này là gì?",
        options: ["Khái niệm nền tảng của chủ đề", "Lịch sử môn học", "Bài tập nâng cao", "Không có nội dung"],
        answerIndex: 0,
        explanation: "Bài học trình bày khái niệm nền tảng kèm ví dụ.",
        topic: "Khái niệm nền tảng",
      },
      {
        type: "true_false",
        prompt: "Bài học có phần ví dụ minh họa cách áp dụng.",
        answer: true,
        explanation: "Mục ví dụ hướng dẫn làm lại bằng tay.",
        topic: "Ví dụ và cách áp dụng",
      },
      {
        type: "fill",
        prompt: "Để nhớ ví dụ, nên làm lại ví dụ bằng ___",
        acceptedAnswers: ["tay", "bằng tay", "tay của mình"],
        explanation: "Làm lại bằng tay giúp nhớ các bước biến đổi.",
        topic: "Ví dụ và cách áp dụng",
      },
      {
        type: "mcq",
        prompt: "Việc gì nên làm ngay trước kỳ thi?",
        options: ["Học mới hoàn toàn", "Ôn lại ý chính và tránh lỗi thường gặp", "Bỏ qua ôn tập", "Chỉ làm bài tập lớn"],
        answerIndex: 1,
        explanation: "Ôn lại ý chính là cách chuẩn bị hiệu quả nhất.",
        topic: "Điểm cần nhớ khi thi",
      },
    ],
  };
}

const analyses = new Map<string, MaterialAnalysis>(
  [
    {
      id: "analysis-mat-c1-ch1",
      materialId: "mat-c1-ch1",
      summary:
        "Chương 1 giới thiệu chuỗi số, tính hội tụ và tiêu chuẩn so sánh, kèm ví dụ tính tổng và xét hội tụ.",
      topics: ["Chuỗi số dương", "Chuỗi hình học", "Tiêu chuẩn so sánh"],
      keyConcepts: [
        "Giới hạn của dãy tổng riêng quyết định tính hội tụ",
        "Chuỗi hình học hội tụ khi |q| < 1",
        "Tiêu chuẩn so sánh với chuỗi p",
      ],
      keywords: ["chuỗi số", "hội tụ", "tiêu chuẩn so sánh", "chuỗi hình học"],
      reviewQuestions: [
        "Chuỗi hình học hội tụ khi nào?",
        "Phát biểu tiêu chuẩn so sánh.",
        "Cho ví dụ một chuỗi hội tụ và một chuỗi phân kỳ.",
      ],
      generatedAt: isoDate(-3),
    },
    {
      id: "analysis-mat-c1-ch4",
      materialId: "mat-c1-ch4",
      summary:
        "Chương 4 trình bày hàm nhiều biến: miền xác định, đạo hàm riêng và cực trị có điều kiện.",
      topics: ["Miền xác định", "Đạo hàm riêng", "Cực trị có điều kiện"],
      keyConcepts: [
        "Đạo hàm riêng lấy theo từng biến",
        "Gradient và điểm tới hạn",
        "Phương pháp nhân tử Lagrange",
      ],
      keywords: ["hàm nhiều biến", "đạo hàm riêng", "gradient", "Lagrange"],
      reviewQuestions: [
        "Tính đạo hàm riêng của f(x, y) = x^2 y.",
        "Điểm tới hạn thỏa điều kiện gì?",
        "Khi nào dùng nhân tử Lagrange?",
      ],
      generatedAt: isoDate(-5),
    },
    {
      id: "analysis-mat-c2-graph",
      materialId: "mat-c2-graph",
      summary:
        "Bài giảng hệ thống hóa cây, đồ thị và các thuật toán duyệt cơ bản cùng độ phức tạp tương ứng.",
      topics: ["Đồ thị và biểu diễn", "Cây và tính chất", "Duyệt BFS và DFS"],
      keyConcepts: [
        "Biểu diễn đồ thị bằng danh sách kề",
        "Cây là đồ thị liên thông không có chu trình",
        "BFS và DFS chạy trong O(V + E)",
      ],
      keywords: ["đồ thị", "cây", "BFS", "DFS"],
      reviewQuestions: [
        "Phân biệt cây và đồ thị tổng quát.",
        "Trình bày BFS và nêu độ phức tạp.",
        "Khi nào chọn DFS thay vì BFS?",
      ],
      generatedAt: isoDate(-4),
    },
    {
      id: "analysis-mat-c2-paste",
      materialId: "mat-c2-paste",
      summary:
        "Tóm tắt ký hiệu độ phức tạp Big-O, các lớp thường gặp và cách so sánh chi phí thuật toán.",
      topics: ["Ký hiệu Big-O", "Các lớp độ phức tạp", "Phân tích vòng lặp"],
      keyConcepts: [
        "Big-O là chặn trên của tốc độ tăng",
        "Các lớp O(1), O(log n), O(n), O(n log n), O(n^2)",
        "Vòng lặp lồng nhau nhân chi phí",
      ],
      keywords: ["Big-O", "độ phức tạp", "thuật toán"],
      reviewQuestions: [
        "Big-O mô tả điều gì về thuật toán?",
        "Sắp xếp các lớp độ phức tạp tăng dần.",
        "Độ phức tạp của hai vòng lặp lồng nhau là bao nhiêu?",
      ],
      generatedAt: isoDate(-2),
    },
  ].map((analysis) => [analysis.materialId, analysis]),
);

// ---------- Lessons ----------

const lessons: Lesson[] = [
  {
    id: "lesson-c1-ch1",
    courseId: "course-calc2",
    materialId: "mat-c1-ch1",
    title: "Chuỗi số: hội tụ và phân kỳ",
    summary:
      "Định nghĩa chuỗi số, chuỗi dương và các tiêu chuẩn hội tụ thường gặp trong đề thi.",
    estimatedMinutes: 35,
    sections: [
      {
        heading: "Chuỗi số là gì",
        paragraphs: [
          "Cho dãy số (aₙ), biểu thức a₁ + a₂ + ... + aₙ + ... được gọi là chuỗi số. Tổng riêng thứ n là Sₙ = a₁ + ... + aₙ.",
          "Nếu dãy tổng riêng (Sₙ) có giới hạn hữu hạn S thì chuỗi hội tụ, ngược lại chuỗi phân kỳ. Điều kiện cần để chuỗi hội tụ là lim aₙ = 0, nhưng điều kiện này chưa đủ.",
        ],
        keyPoints: [
          "Hội tụ nghĩa là dãy tổng riêng Sₙ có giới hạn hữu hạn",
          "lim aₙ = 0 là điều kiện cần, không phải điều kiện đủ",
        ],
      },
      {
        heading: "Chuỗi dương và tiêu chuẩn so sánh",
        paragraphs: [
          "Với chuỗi có số hạng không âm, ta có thể dùng tiêu chuẩn so sánh: nếu 0 ≤ aₙ ≤ bₙ và Σbₙ hội tụ thì Σaₙ hội tụ.",
          "Chuỗi so sánh thường dùng nhất là chuỗi hình học Σqⁿ (hội tụ khi |q| < 1) và chuỗi p Σ1/nᵖ (hội tụ khi p > 1).",
        ],
        keyPoints: [
          "Σqⁿ hội tụ khi |q| < 1, phân kỳ khi |q| ≥ 1",
          "Σ1/nᵖ hội tụ khi p > 1, phân kỳ khi p ≤ 1",
        ],
      },
      {
        heading: "Tiêu chuẩn D'Alembert và Cauchy",
        paragraphs: [
          "Tiêu chuẩn D'Alembert: nếu lim aₙ₊₁/aₙ = q < 1 thì chuỗi hội tụ, q > 1 thì phân kỳ. Tiêu chuẩn Cauchy (căn thức): lim ⁿ√aₙ = q với ý nghĩa tương tự.",
          "Khi giới hạn bằng 1 thì cả hai tiêu chuẩn không kết luận, phải đổi sang tiêu chuẩn so sánh hoặc tích phân.",
        ],
        keyPoints: [
          "D'Alembert hiệu quả với aₙ chứa giai thừa hoặc luỹ thừa",
          "Giới hạn bằng 1: tiêu chuẩn không kết luận",
        ],
      },
    ],
    flashcardCount: 12,
    quizId: "quiz-c1-ch1",
    source: "ai",
    createdAt: isoDate(-3),
  },
  {
    id: "lesson-c2-graph",
    courseId: "course-dsa",
    materialId: "mat-c2-graph",
    title: "Đồ thị: biểu diễn và duyệt BFS, DFS",
    summary:
      "Ba cách biểu diễn đồ thị và hai thuật toán duyệt cơ bản kèm độ phức tạp.",
    estimatedMinutes: 40,
    sections: [
      {
        heading: "Biểu diễn đồ thị",
        paragraphs: [
          "Đồ thị có thể biểu diễn bằng ma trận kề, danh sách kề hoặc danh sách cạnh. Ma trận kề tốn O(V²) bộ nhớ nhưng tra cứu cạnh trong O(1).",
          "Danh sách kề tốn O(V + E) bộ nhớ, phù hợp với đồ thị thưa, và là lựa chọn mặc định trong bài tập lập trình.",
        ],
        keyPoints: [
          "Ma trận kề: tra cứu O(1), bộ nhớ O(V²)",
          "Danh sách kề: bộ nhớ O(V + E), hợp đồ thị thưa",
        ],
      },
      {
        heading: "Duyệt theo chiều rộng BFS",
        paragraphs: [
          "BFS dùng hàng đợi, duyệt theo lớp: đỉnh gần nguồn trước. Ứng dụng quan trọng nhất là tìm đường đi ngắn nhất trên đồ thị không trọng số.",
          "Độ phức tạp là O(V + E) khi dùng danh sách kề, mỗi đỉnh và mỗi cạnh chỉ được xét một lần.",
        ],
        keyPoints: ["BFS dùng hàng đợi", "Tìm đường ngắn nhất vô trọng số, O(V + E)"],
      },
      {
        heading: "Duyệt theo chiều sâu DFS",
        paragraphs: [
          "DFS dùng ngăn xếp hoặc cài đặt đệ quy, đi sâu hết một nhánh rồi quay lại. Ứng dụng: tìm thành phần liên thông, sắp xếp topo, chu trình.",
          "DFS cũng có độ phức tạp O(V + E) nhưng thứ tự thăm khác BFS, không dùng để tìm đường ngắn nhất.",
        ],
        keyPoints: ["DFS dùng ngăn xếp hoặc đệ quy", "Sắp xếp topo chỉ có trên DAG"],
      },
    ],
    flashcardCount: 9,
    quizId: "quiz-c2-graph",
    source: "ai",
    createdAt: isoDate(-4),
  },
  {
    id: "lesson-c3-ch1",
    courseId: "course-marx",
    materialId: "mat-c3-ch1",
    title: "Vật chất và ý thức",
    summary: "Định nghĩa vật chất của Lênin, đặc tính của vật chất và mối quan hệ với ý thức.",
    estimatedMinutes: 25,
    sections: [
      {
        heading: "Định nghĩa vật chất",
        paragraphs: [
          "Vật chất là một phạm trù triết học dùng để chỉ thực tại khách quan được đem lại cho con người trong cảm giác, được cảm giác của chúng ta chép lại, chụp lại, phản ánh, và tồn tại không lệ thuộc vào cảm giác.",
          "Ý nghĩa: giải quyết mặt thứ nhất của vấn đề cơ bản triết học, chống chủ nghĩa duy tâm và chủ nghĩa khoái cảm thô thiển.",
        ],
        keyPoints: [
          "Thuộc tính cơ bản nhất của vật chất là tồn tại khách quan",
          "Phạm trù vật chất rộng hơn khái niệm vật thể",
        ],
      },
      {
        heading: "Ý thức và nguồn gốc của ý thức",
        paragraphs: [
          "Ý thức là sự phản ánh năng động, sáng tạo thế giới khách quan vào bộ óc con người. Nguồn gốc tự nhiên là bộ óc người, nguồn gốc xã hội là thực tiễn.",
          "Ý thức tác động trở lại vật chất thông qua hoạt động thực tiễn của con người, đây là mặt thứ hai của vấn đề cơ bản triết học.",
        ],
        keyPoints: [
          "Ý thức: phản ánh năng động, sáng tạo",
          "Thực tiễn là nguồn gốc xã hội của ý thức",
        ],
      },
    ],
    flashcardCount: 8,
    source: "ai",
    createdAt: isoDate(-2),
  },
];

// ---------- Flashcards ----------

function card(
  id: string,
  courseId: string,
  lessonId: string | undefined,
  topic: string,
  front: string,
  back: string,
  dueInDays: number,
  intervalDays: number,
  ease = 2.5,
  reps = 3,
  lapses = 0,
): Flashcard {
  return {
    id,
    courseId,
    lessonId,
    topic,
    front,
    back,
    source: "ai",
    srs: { ease, intervalDays, dueAt: isoDate(dueInDays), reps, lapses },
  };
}

const flashcards: Flashcard[] = [
  card(
    "fc-1",
    "course-calc2",
    "lesson-c1-ch1",
    "Chuỗi số dương",
    "Phát biểu tiêu chuẩn so sánh với chuỗi p",
    "So sánh với Σ1/nᵖ: chuỗi hội tụ khi p > 1, phân kỳ khi p ≤ 1.",
    -1,
    1,
    2.3,
    2,
    1,
  ),
  card(
    "fc-2",
    "course-calc2",
    "lesson-c1-ch1",
    "Chuỗi số dương",
    "Chuỗi hình học Σqⁿ hội tụ khi nào?",
    "Hội tụ khi |q| < 1; phân kỳ khi |q| ≥ 1.",
    0,
    3,
  ),
  card(
    "fc-3",
    "course-calc2",
    "lesson-c1-ch1",
    "Chuỗi số dương",
    "Điều kiện cần để chuỗi Σaₙ hội tụ?",
    "lim aₙ = 0. Điều kiện này chưa đủ: chuỗi điều hòa Σ1/n có lim aₙ = 0 nhưng phân kỳ.",
    0,
    4,
    2.6,
    4,
  ),
  card(
    "fc-4",
    "course-calc2",
    "lesson-c1-ch1",
    "Tiêu chuẩn D'Alembert",
    "Tiêu chuẩn D'Alembert kết luận gì khi lim aₙ₊₁/aₙ = 1?",
    "Không kết luận, phải dùng tiêu chuẩn khác như so sánh hoặc tích phân.",
    0,
    2,
    2.2,
    2,
    1,
  ),
  card(
    "fc-5",
    "course-calc2",
    "lesson-c1-ch1",
    "Tiêu chuẩn Cauchy",
    "Tiêu chuẩn Cauchy (căn thức) dùng lim nào?",
    "lim ⁿ√aₙ: nhỏ hơn 1 hội tụ, lớn hơn 1 phân kỳ, bằng 1 không kết luận.",
    1,
    5,
  ),
  card(
    "fc-6",
    "course-calc2",
    "lesson-c1-ch1",
    "Chuỗi số bất kỳ",
    "Hội tụ tuyệt đối của chuỗi Σaₙ nghĩa là gì?",
    "Chuỗi Σ|aₙ| hội tụ. Hội tụ tuyệt đối kéo theo hội tụ thường.",
    2,
    7,
  ),
  card(
    "fc-7",
    "course-dsa",
    "lesson-c2-graph",
    "Biểu diễn đồ thị",
    "So sánh bộ nhớ ma trận kề và danh sách kề",
    "Ma trận kề O(V²), danh sách kề O(V + E), hợp đồ thị thưa.",
    0,
    3,
  ),
  card(
    "fc-8",
    "course-dsa",
    "lesson-c2-graph",
    "BFS",
    "BFS dùng cấu trúc dữ liệu gì và tìm được gì?",
    "Hàng đợi; tìm đường đi ngắn nhất về số cạnh trên đồ thị không trọng số.",
    -1,
    1,
    2.4,
    3,
    1,
  ),
  card(
    "fc-9",
    "course-dsa",
    "lesson-c2-graph",
    "DFS",
    "DFS cài đặt bằng những cách nào?",
    "Ngăn xếp tường minh hoặc đệ quy; ứng dụng tìm thành phần liên thông, topo, chu trình.",
    0,
    2,
  ),
  card(
    "fc-10",
    "course-dsa",
    "lesson-c2-graph",
    "Sắp xếp topo",
    "Sắp xếp topo áp dụng cho loại đồ thị nào?",
    "Đồ thị có hướng không có chu trình (DAG); kết quả không duy nhất.",
    3,
    6,
  ),
  card(
    "fc-11",
    "course-marx",
    "lesson-c3-ch1",
    "Vật chất",
    "Trình bày định nghĩa vật chất của Lênin",
    "Vật chất là phạm trù triết học chỉ thực tại khách quan được đem lại cho con người trong cảm giác, được cảm giác chép lại, chụp lại, phản ánh, và tồn tại không lệ thuộc vào cảm giác.",
    0,
    2,
  ),
  card(
    "fc-12",
    "course-marx",
    "lesson-c3-ch1",
    "Ý thức",
    "Nguồn gốc của ý thức gồm những gì?",
    "Nguồn gốc tự nhiên: bộ óc người. Nguồn gốc xã hội: hoạt động thực tiễn.",
    -2,
    1,
    2.1,
    2,
    2,
  ),
  card(
    "fc-13",
    "course-prob",
    undefined,
    "Biến ngẫu nhiên",
    "Phân phối Bernoulli dùng cho loại biến nào?",
    "Biến nhị nhận giá trị 1 với xác suất p, giá trị 0 với xác suất 1-p.",
    4,
    4,
  ),
  card(
    "fc-14",
    "course-calc2",
    "lesson-c1-ch1",
    "Chuỗi điều hòa",
    "Chuỗi điều hòa Σ1/n hội tụ hay phân kỳ?",
    "Phân kỳ, dù lim aₙ = 0. Đây là ví dụ phản ví dụ kinh điển.",
    1,
    4,
  ),
];

// ---------- Quizzes ----------

const quizzes: Quiz[] = [
  {
    id: "quiz-c1-ch1",
    version: 0,
    courseId: "course-calc2",
    lessonId: "lesson-c1-ch1",
    title: "Kiểm tra: Chuỗi số",
    source: "ai",
    questions: [
      {
        id: "q1",
        type: "mcq",
        prompt: "Cho 0 ≤ aₙ ≤ bₙ với mọi n và chuỗi Σbₙ hội tụ. Kết luận đúng là gì?",
        options: [
          "Chuỗi Σaₙ hội tụ",
          "Chuỗi Σaₙ phân kỳ",
          "Không thể kết luận gì về Σaₙ",
          "Σaₙ hội tụ tuyệt đối",
        ],
        answerIndex: 0,
        explanation:
          "Theo tiêu chuẩn so sánh, khi 0 ≤ aₙ ≤ bₙ và Σbₙ hội tụ thì Σaₙ cũng hội tụ.",
        topic: "Chuỗi số dương",
      },
      {
        id: "q2",
        type: "true_false",
        prompt: "Chuỗi điều hòa Σ1/n phân kỳ.",
        answer: true,
        explanation:
          "Đúng. p = 1 nên theo chuỗi p, chuỗi phân kỳ dù lim 1/n = 0.",
        topic: "Chuỗi điều hòa",
      },
      {
        id: "q3",
        type: "mcq",
        prompt: "Chuỗi p Σ1/nᵖ hội tụ khi nào?",
        options: ["p > 1", "p ≥ 1", "p < 1", "Mọi p > 0"],
        answerIndex: 0,
        explanation: "Chuỗi p hội tụ khi p > 1 và phân kỳ khi p ≤ 1.",
        topic: "Chuỗi số dương",
      },
      {
        id: "q4",
        type: "fill",
        prompt: "Chuỗi hình học Σqⁿ hội tụ khi |q| nhỏ hơn bao nhiêu? (điền số)",
        acceptedAnswers: ["1", "một", "1.0", "1,0"],
        explanation: "Chuỗi hình học hội tụ khi |q| < 1, tổng là a/(1-q).",
        topic: "Chuỗi hình học",
      },
      {
        id: "q5",
        type: "true_false",
        prompt: "Nếu lim aₙ = 0 thì chuỗi Σaₙ hội tụ.",
        answer: false,
        explanation:
          "Sai. lim aₙ = 0 chỉ là điều kiện cần. Ví dụ phản ví dụ: chuỗi điều hòa Σ1/n phân kỳ.",
        topic: "Điều kiện cần",
      },
    ],
  },
  {
    id: "quiz-c2-graph",
    version: 0,
    courseId: "course-dsa",
    lessonId: "lesson-c2-graph",
    title: "Kiểm tra: Đồ thị và duyệt",
    source: "ai",
    questions: [
      {
        id: "q1",
        type: "mcq",
        prompt: "BFS dùng cấu trúc dữ liệu nào làm nền tảng?",
        options: ["Hàng đợi (queue)", "Ngăn xếp (stack)", "Cây nhị phân", "Bảng băm"],
        answerIndex: 0,
        explanation: "BFS duyệt theo lớp nên dùng hàng đợi FIFO.",
        topic: "BFS",
      },
      {
        id: "q2",
        type: "true_false",
        prompt: "DFS có thể cài đặt bằng đệ quy.",
        answer: true,
        explanation: "Đúng, đệ quy chính là dùng ngăn xếp của hệ thống.",
        topic: "DFS",
      },
      {
        id: "q3",
        type: "fill",
        prompt:
          "Duyệt BFS trên đồ thị biểu diễn bằng danh sách kề có độ phức tạp O(V + ?). (điền một chữ cái hoa)",
        acceptedAnswers: ["e", "E"],
        explanation: "Mỗi đỉnh và mỗi cạnh chỉ được xét một lần: O(V + E).",
        topic: "Độ phức tạp",
      },
      {
        id: "q4",
        type: "mcq",
        prompt: "Sắp xếp topo chỉ áp dụng được cho loại đồ thị nào?",
        options: [
          "Đồ thị có hướng không chu trình (DAG)",
          "Đồ thị vô hướng liên thông",
          "Đồ thị có trọng số âm",
          "Mọi đồ thị có hướng",
        ],
        answerIndex: 0,
        explanation: "Sắp xếp topo tồn tại khi và chỉ khi đồ thị có hướng không có chu trình.",
        topic: "Sắp xếp topo",
      },
    ],
  },
];

// ---------- Tasks ----------

const tasks: Task[] = [
  {
    id: "task-1",
    courseId: "course-calc2",
    title: "Làm bài tập tuần 5: chuỗi số dương",
    deadline: isoDate(2),
    priority: 4,
    difficulty: 3,
    estimatedMinutes: 90,
    status: "todo",
  },
  {
    id: "task-2",
    courseId: "course-dsa",
    title: "Báo cáo bài tập lớn: cài đặt Dijkstra",
    deadline: isoDate(4),
    priority: 5,
    difficulty: 4,
    estimatedMinutes: 180,
    status: "in_progress",
  },
  {
    id: "task-3",
    courseId: "course-marx",
    title: "Đọc trước chương Vật chất và ý thức",
    deadline: isoDate(1),
    priority: 2,
    difficulty: 1,
    estimatedMinutes: 30,
    status: "todo",
  },
  {
    id: "task-4",
    courseId: "course-calc2",
    title: "Làm đề thi thử Giải tích 2 năm 2024",
    deadline: isoDate(5),
    priority: 3,
    difficulty: 3,
    estimatedMinutes: 120,
    status: "todo",
  },
  {
    id: "task-5",
    courseId: "course-dsa",
    title: "Nộp phiếu bài tập tuần 4: đệ quy",
    deadline: isoDate(-1),
    priority: 4,
    difficulty: 2,
    estimatedMinutes: 45,
    status: "todo",
  },
  {
    id: "task-6",
    courseId: "course-dsa",
    title: "Xem lại bài giảng ma trận thưa",
    deadline: isoDate(-2),
    priority: 2,
    difficulty: 2,
    estimatedMinutes: 60,
    status: "done",
  },
];

// ---------- Study plan (this week) ----------

const studyPlan: StudyPlanEntry[] = [
  {
    id: "plan-1",
    date: isoDate(-2),
    activity: "lesson",
    title: "Học bài: Chuỗi số hội tụ và phân kỳ",
    courseId: "course-calc2",
    plannedMinutes: 35,
    status: "done",
  },
  {
    id: "plan-8",
    date: isoDate(-2),
    activity: "review",
    title: "Ôn 10 thẻ: Biểu diễn đồ thị",
    courseId: "course-dsa",
    plannedMinutes: 45,
    status: "done",
  },
  {
    id: "plan-2",
    date: isoDate(-2),
    activity: "quiz",
    title: "Kiểm tra 10 câu: biểu diễn đồ thị",
    courseId: "course-dsa",
    plannedMinutes: 20,
    status: "missed",
  },
  {
    id: "plan-3",
    date: isoDate(-1),
    activity: "flashcards",
    title: "Ôn thẻ flashcard môn Triết",
    courseId: "course-marx",
    plannedMinutes: 15,
    status: "done",
  },
  {
    id: "plan-9",
    date: isoDate(-1),
    activity: "lesson",
    title: "Đọc lại tóm tắt: hàm nhiều biến",
    courseId: "course-calc2",
    plannedMinutes: 20,
    status: "done",
  },
  {
    id: "plan-4",
    date: isoDate(0),
    activity: "flashcards",
    title: "Ôn 8 thẻ đến hạn: Giải tích 2",
    courseId: "course-calc2",
    plannedMinutes: 15,
    status: "planned",
  },
  {
    id: "plan-5",
    date: isoDate(0),
    activity: "lesson",
    title: "Học bài: Vật chất và ý thức",
    courseId: "course-marx",
    plannedMinutes: 25,
    status: "planned",
  },
  {
    id: "plan-6",
    date: isoDate(1),
    activity: "quiz",
    title: "Kiểm tra: Chuỗi số (lần 2)",
    courseId: "course-calc2",
    plannedMinutes: 20,
    status: "planned",
  },
  {
    id: "plan-7",
    date: isoDate(3),
    activity: "review",
    title: "Ôn lộ trình hở: độ phức tạp amortized",
    courseId: "course-dsa",
    plannedMinutes: 30,
    status: "planned",
  },
];

// ---------- Study sessions (recent) ----------

const studySessions: StudySession[] = [
  { id: "ses-1", courseId: "course-calc2", kind: "lesson", startedAt: isoDate(-6), minutes: 45 },
  { id: "ses-2", courseId: "course-dsa", kind: "flashcards", startedAt: isoDate(-5), minutes: 15 },
  { id: "ses-3", courseId: "course-calc2", kind: "quiz", startedAt: isoDate(-4), minutes: 25 },
  { id: "ses-4", courseId: "course-marx", kind: "lesson", startedAt: isoDate(-3), minutes: 30 },
  { id: "ses-5", courseId: "course-calc2", kind: "review", startedAt: isoDate(-2), minutes: 40 },
  { id: "ses-6", courseId: "course-dsa", kind: "minigame", startedAt: isoDate(-1), minutes: 18 },
  { id: "ses-7", courseId: "course-calc2", kind: "flashcards", startedAt: isoDate(0), minutes: 12 },
];

// ---------- XP ledger (seeded: one award per demo session, same guard format as the real provider) ----------

const xpLedger: Array<{
  id: string;
  amount: number;
  source: XpSource;
  description: string;
  awardedAt: string;
}> = studySessions.map((session) => ({
  id: `xp-${session.id}`,
  amount: XP_PER_SESSION_KIND[session.kind],
  source: session.kind,
  description: xpEventKey(session.id),
  awardedAt: session.startedAt,
}));

// ---------- Knowledge gaps ----------

const knowledgeGaps: KnowledgeGap[] = [
  {
    id: "gap-1",
    courseId: "course-calc2",
    topic: "Chuỗi số dương: các tiêu chuẩn",
    accuracyPct: 42,
    severity: "high",
    status: "open",
    lastSeenAt: isoDate(-1),
  },
  {
    id: "gap-2",
    courseId: "course-dsa",
    topic: "Độ phức tạp amortized",
    accuracyPct: 58,
    severity: "medium",
    status: "open",
    lastSeenAt: isoDate(-4),
  },
  {
    id: "gap-3",
    courseId: "course-marx",
    topic: "Phép biện chứng: các cặp phạm trù",
    accuracyPct: 61,
    severity: "low",
    status: "open",
    lastSeenAt: isoDate(-6),
  },
];

// ---------- Weekly chart (fixed, non-round hours) ----------

const WEEK_HOURS = [1.2, 2.4, 0, 3.1, 0.8, 2.6, 1.4];

const weeklyHours: DayHours[] = WEEK_HOURS.map((hours, i) => {
  const daysAgo = WEEK_HOURS.length - 1 - i;
  return { date: isoDate(-daysAgo), label: todayLabel(daysAgo), hours };
});

// ---------- Profile (derived from the demo rows — nothing canned) ----------

const profileName = "Minh Anh";

function derivedProfile(): Profile {
  const weekStart = startOfLocalWeek(new Date()).getTime();
  let xp = 0;
  let xpThisWeek = 0;
  for (const row of xpLedger) {
    xp += row.amount;
    if (new Date(row.awardedAt).getTime() >= weekStart) xpThisWeek += row.amount;
  }
  const days = studySessions.map((s) => dayIsoOf(s.startedAt));
  const streak = streakFromSessionDays(days, dayIsoOf(new Date().toISOString()));
  const today = dayIsoOf(new Date().toISOString());
  const lastActiveDate = days.length > 0 ? days.sort()[days.length - 1] : today;
  return {
    displayName: profileName,
    xp,
    xpThisWeek,
    streakCurrent: streak.current,
    streakLongest: streak.longest,
    lastActiveDate,
  };
}

// ---------- Provider ----------

function courseName(courseId: string): string {
  return courses.find((c) => c.id === courseId)?.name ?? courseId;
}

let userCourseCount = 0;
let userMaterialCount = 0;
const privateFileSizes = new Map<string, number>();

function privateBytesUsed(): number {
  return [...privateFileSizes.values()].reduce((total, bytes) => total + bytes, 0);
}
let userLessonCount = 0;
let userCardCount = 0;
let userQuizCount = 0;
let userGapCount = 0;
let userSessionCount = 0;
let userXpCount = 0;
let userConversationCount = 0;
let userLibraryCount = 0;
/** attempts recorded this session; feeds recomputeGaps (lost on server restart) */
const userQuizAttempts: QuizAttempt[] = [];

/** Tutor conversation history (Phase 7): in-memory, lost on server restart.
 * Array order IS last-touched order — create pushes, every update moves the
 * row to the end — mirroring the real provider's updated_at-desc lists. */
const tutorConversations: TutorConversation[] = [];

// ---------- Shared library (phase 9c): demo documents + the same wallet rules ----------
// The mock walks the SAME pure schedules (src/lib/library-wallet.ts) as the D1
// provider so the prototype cannot lie about the credits rules. The demo user
// owns no documents and starts level 1, so downloads land on the wallet
// rejection — the honest demo of the level gate.

const librarySchools: School[] = [
  { id: "school-bkhn", name: "Trường Đại học Bách khoa Hà Nội", shortName: "Bách khoa Hà Nội" },
  { id: "school-neu", name: "Trường Đại học Kinh tế Quốc dân", shortName: "Kinh tế Quốc dân" },
];

const librarySubjects: Subject[] = [
  { id: "subject-giai-tich", name: "Giải tích" },
  { id: "subject-ctdl", name: "Cấu trúc dữ liệu và giải thuật" },
  { id: "subject-vi-mo", name: "Kinh tế vi mô" },
];

type MockLibraryDocument = LibraryDocumentDetail & {
  fileHash: string;
};

const libraryDocuments: MockLibraryDocument[] = [
  {
    id: "lib-demo-1",
    title: "Giải tích 2: Chuỗi số và hội tụ",
    type: "txt",
    wordCount: 1840,
    downloadsCount: 12,
    schoolId: "school-bkhn",
    schoolName: "Trường Đại học Bách khoa Hà Nội",
    subjectId: "subject-giai-tich",
    subjectName: "Giải tích",
    courseCode: "MI2021",
    createdAt: isoDate(-4),
    fileHash: "demo-hash-1",
    text: "CHƯƠNG 3: CHUỖI SỐ\n\n1. Định nghĩa. Cho dãy số (u_n). Chuỗi số là tổng u_1 + u_2 + ... + u_n + ...\n\n2. Điều kiện cần. Nếu chuỗi số hội tụ thì u_n -> 0 khi n -> vô cực. Điều kiện này KHÔNG đủ: chuỗi điều hòa u_n = 1/n có u_n -> 0 nhưng phân kỳ.\n\n3. Chuỗi hình học. Sum(q^n) hội tụ khi |q| < 1 với tổng 1/(1-q), phân kỳ khi |q| >= 1.\n\n4. Tiêu chuẩn so sánh, tiêu chuẩn tỉ số d'Alembert và tiêu chuẩn căn thức Cauchy: các bước kiểm tra hội tụ cho chuỗi dương.\n\n5. Chuỗi đan dấu: tiêu chuẩn Leibniz và phần dư. Chuỗi phân nghiêng: hội tụ tuyệt đối kéo theo hội tụ thường.",
  },
  {
    id: "lib-demo-2",
    title: "Cấu trúc dữ liệu: Cây nhị phân tìm kiếm",
    type: "docx",
    wordCount: 2260,
    downloadsCount: 7,
    schoolId: "school-bkhn",
    schoolName: "Trường Đại học Bách khoa Hà Nội",
    subjectId: "subject-ctdl",
    subjectName: "Cấu trúc dữ liệu và giải thuật",
    createdAt: isoDate(-2),
    fileHash: "demo-hash-2",
    previewHtml:
      "<h2>Cây nhị phân tìm kiếm (BST)</h2><p><strong>Tính chất:</strong> với mọi nút, các khóa ở cây con trái nhỏ hơn khóa của nút và các khóa ở cây con phải lớn hơn.</p><ul><li>Tìm kiếm, chèn, xóa: O(h) với h là chiều cao cây.</li><li>Cây cân bằng (AVL, đỏ-đen) giữ h = O(log n).</li><li>Duyệt inorder cho dãy khóa tăng dần.</li></ul><p>Xóa nút có hai con: thay bằng nút nhỏ nhất của cây con phải (successor) hoặc nút lớn nhất của cây con trái (predecessor).</p>",
  },
  {
    id: "lib-demo-3",
    title: "Kinh tế vi mô: Cung cầu và thặng dư",
    type: "pdf",
    wordCount: 940,
    downloadsCount: 21,
    schoolId: "school-neu",
    schoolName: "Trường Đại học Kinh tế Quốc dân",
    subjectId: "subject-vi-mo",
    subjectName: "Kinh tế vi mô",
    createdAt: isoDate(-1),
    fileHash: "demo-hash-3",
  },
];

/** The wallet rows: append-only, same shape as the D1 tables. */
const libraryGrants: { kind: "level_up" | "weekly"; periodKey: string; amount: number }[] = [];
const libraryDownloads: { documentId: string; downloadedAt: string }[] = [];
/** One report per user per document (the demo has one user). */
const libraryReports = new Set<string>();

const ACCURACY_BY_COURSE: Record<string, number | null> = {
  "course-calc2": 42,
  "course-dsa": 68,
  "course-marx": 74,
  "course-prob": null,
};

const DEMO_MASTERY = new Map([
  ["course-calc2", 72],
  ["course-dsa", 48],
  ["course-marx", 31],
  ["course-prob", 55],
]);

function demoCourseProgress() {
  return courses.flatMap(({ id, name, color }) => {
    const percent = DEMO_MASTERY.get(id);
    return percent === undefined ? [] : [{ courseId: id, name, color, percent }];
  });
}

function removeMatching<T>(rows: T[], matches: (row: T) => boolean) {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (matches(rows[i])) rows.splice(i, 1);
  }
}

function removeMockMaterial(id: string) {
  if (!materials.some((material) => material.id === id)) return false;
  const linked = new Set(lessons.filter((lesson) => lesson.materialId === id).map((lesson) => lesson.id));
  const linkedQuizzes = new Set(quizzes.filter((quiz) => quiz.lessonId && linked.has(quiz.lessonId)).map((quiz) => quiz.id));
  for (const entry of studyPlan) {
    if (entry.targetId && (entry.activity === "quiz" ? linkedQuizzes : linked).has(entry.targetId)) {
      entry.targetId = undefined;
    }
  }
  removeMatching(flashcards, (row) => Boolean(row.lessonId && linked.has(row.lessonId)));
  removeMatching(quizzes, (row) => Boolean(row.lessonId && linked.has(row.lessonId)));
  removeMatching(lessons, (row) => linked.has(row.id));
  removeMatching(materials, (row) => row.id === id);
  analyses.delete(id);
  privateFileSizes.delete(id);
  return true;
}

function findLinkedLesson(materialId: string): Lesson | null {
  return lessons
    .filter((lesson) => lesson.materialId === materialId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0] ?? null;
}

function mockPlanTargets(): StudyPlanTarget[] {
  return [
    ...lessons.map(({ id, courseId, title }) => ({ id, courseId, title, activity: "lesson" as const })),
    ...lessons.filter((lesson) => flashcards.some((card) => card.lessonId === lesson.id))
      .map(({ id, courseId, title }) => ({ id, courseId, title, activity: "flashcards" as const })),
    ...quizzes.map(({ id, courseId, title }) => ({ id, courseId, title, activity: "quiz" as const })),
  ];
}

function completeMockPlan(activity: StudyPlanTarget["activity"], courseId: string, targetId: string) {
  const today = studyPlanDay(new Date());
  const entry = studyPlan.filter((item) =>
    item.courseId === courseId && item.activity === activity && item.targetId === targetId
    && item.status !== "done" && (item.calendarDay ?? studyPlanDay(new Date(item.date))) <= today,
  ).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))[0];
  if (!entry) return false;
  entry.status = "done";
  entry.completedAutomatically = true;
  return true;
}

export const mockDataProvider: DataProvider = {
  async getProfile() {
    return derivedProfile();
  },

  async createCourse(input) {
    const id = `course-user-${++userCourseCount}`;
    const course: Course = {
      id,
      name: input.name,
      color: input.color,
      goal: input.goal,
      milestones: input.examDate
        ? [{ id: crypto.randomUUID(), name: null, dueAt: input.examDate, calendarDay: input.examDay }]
        : [],
      description: "Môn học do bạn tạo.",
    };
    courses.unshift(course);
    return course;
  },

  async createCourseMilestone(courseId, input) {
    const course = courses.find(({ id }) => id === courseId);
    if (!course) return null;
    const milestone = { ...input, id: crypto.randomUUID() };
    course.milestones.push(milestone);
    return milestone;
  },

  async updateCourseMilestone(courseId, milestoneId, input) {
    const course = courses.find(({ id }) => id === courseId);
    const index = course?.milestones.findIndex(({ id }) => id === milestoneId) ?? -1;
    if (!course || index < 0) return null;
    const milestone = { ...input, id: milestoneId };
    course.milestones[index] = milestone;
    return milestone;
  },

  async deleteCourseMilestone(courseId, milestoneId) {
    const course = courses.find(({ id }) => id === courseId);
    const index = course?.milestones.findIndex(({ id }) => id === milestoneId) ?? -1;
    if (!course || index < 0) return false;
    course.milestones.splice(index, 1);
    return true;
  },

  async createMaterial(input) {
    // short fake processing delay so the pending state is visible
    await new Promise((resolve) => setTimeout(resolve, 900));
    const bytes = input.type !== "paste" && !input.extractionError ? input.fileBytes?.byteLength : undefined;
    if (bytes !== undefined) {
      if (bytes === 0 || bytes > MAX_MATERIAL_BYTES) throw new PrivateStorageError("fileTooLarge");
      if (privateBytesUsed() + bytes > MAX_PRIVATE_STORAGE_BYTES) throw new PrivateStorageError("storageLimit");
    }
    const material: Material = {
      id: `mat-user-${++userMaterialCount}`,
      courseId: input.courseId,
      name: input.name,
      type: input.type,
      // the analyze flow (Analyze button) moves it to analyzed with a canned analysis
      status: "pending",
      ...(input.type === "pdf" || input.type === "docx"
        ? { pages: Math.max(1, Math.round((input.sizeBytes ?? 145_000) / 47_300)) }
        : {
            wordCount:
              input.wordCount ?? Math.max(1, Math.round((input.sizeBytes ?? 6_200) / 6.4)),
          }),
      uploadedAt: new Date().toISOString(),
    };
    if (bytes !== undefined) privateFileSizes.set(material.id, bytes);
    materials.unshift(material);
    return material;
  },

  async getDashboard(timeZone): Promise<DashboardData> {
    const profile = derivedProfile();
    const now = new Date();
    const schedule = dashboardSchedule(courses, now, courseTimeZone(timeZone));
    const deadlines = [
      ...tasks
        .filter((t) => t.status !== "done" && daysLeft(t.deadline) >= 0)
        .map((t) => ({
          id: t.id,
          kind: "task" as const,
          title: t.title,
          courseId: t.courseId!,
          courseName: courseName(t.courseId!),
          dueAt: t.deadline,
          daysLeft: daysLeft(t.deadline),
        })),
      ...schedule.deadlines,
    ]
      .filter(({ daysLeft }) => daysLeft <= DASHBOARD_DEADLINE_WINDOW_DAYS)
      .sort((a, b) => a.daysLeft - b.daysLeft)
      .slice(0, 4);

    const thisWeek = studyPlan.filter((p) => {
      const diff = -daysLeft(p.date);
      return diff >= 0 && diff <= 6;
    });
    const doneMinutes = thisWeek
      .filter((p) => p.status === "done")
      .reduce((s, p) => s + p.plannedMinutes, 0);
    const plannedMinutes = thisWeek.reduce((s, p) => s + p.plannedMinutes, 0);
    const completionPct =
      plannedMinutes > 0 ? Math.round((doneMinutes / plannedMinutes) * 100) : 0;
    const doneHours = Math.round((doneMinutes / 60) * 10) / 10;
    const plannedHours = Math.round((plannedMinutes / 60) * 10) / 10;

    // Same scoring engine as real mode, fed with the canned demo world.
    const dueByCourse = new Map<string, number>();
    for (const card of flashcards) {
      if (new Date(card.srs.dueAt) <= new Date()) {
        dueByCourse.set(card.courseId, (dueByCourse.get(card.courseId) ?? 0) + 1);
      }
    }
    const todayFocus = scoreFocus({
      now,
      courses: schedule.focusCourses,
      tasks,
      planEntries: thisWeek,
      gaps: knowledgeGaps,
      dueCards: [...dueByCourse].map(([courseId, count]) => ({ courseId, count })),
      // canned demo accuracy, like every other number in the mock world
      lastAttemptPct: 42,
    });

    return {
      todayFocus,
      deadlines,
      nextMilestoneAt: schedule.nextDueAt,
      weeklyHours,
      courseProgress: demoCourseProgress(),
      completion: { pct: completionPct, doneHours, plannedHours },
      streak: { current: profile.streakCurrent, longest: profile.streakLongest },
      xp: { total: profile.xp, thisWeek: profile.xpThisWeek },
    };
  },

  async getCourses() {
    return courses;
  },

  async getCourse(id: string) {
    const course = courses.find((c) => c.id === id);
    if (!course) throw new Error(`Course not found: ${id}`);
    return {
      course,
      materials: materials.filter((m) => m.courseId === id),
      lessons: lessons.filter((l) => l.courseId === id),
      accuracyPct: ACCURACY_BY_COURSE[id] ?? null,
      dueCards: flashcards.filter(
        (f) => f.courseId === id && new Date(f.srs.dueAt) <= new Date(),
      ).length,
    };
  },

  async getMaterialAnalysisInput(
    materialId: string,
  ): Promise<{ courseId: string; name: string; rawText: string | null } | null> {
    const material = materials.find((m) => m.id === materialId);
    if (!material) return null;
    return { courseId: material.courseId, name: material.name, rawText: null };
  },

  async getMaterialAnalyses(courseId?: string): Promise<MaterialAnalysis[]> {
    return [...analyses.values()].filter(
      (a) => !courseId || materials.find((m) => m.id === a.materialId)?.courseId === courseId,
    );
  },

  async upsertAnalysis(materialId: string, analysis: AnalysisResult): Promise<void> {
    const previous = analyses.get(materialId);
    analyses.set(materialId, {
      id: previous?.id ?? `analysis-${materialId}`,
      materialId,
      ...analysis,
      generatedAt: new Date().toISOString(),
    });
  },

  async updateMaterialStatus(
    materialId: string,
    status: Material["status"],
    errorMessage?: string,
  ): Promise<void> {
    const material = materials.find((m) => m.id === materialId);
    if (!material) throw new Error(`Material not found: ${materialId}`);
    material.status = status;
    material.errorMessage = errorMessage;
  },

  async getMaterials(courseId?: string) {
    return courseId ? materials.filter((m) => m.courseId === courseId) : materials;
  },

  async deleteMaterial(id) { return removeMockMaterial(id); },

  async deleteCourse(id) {
    if (!courses.some((course) => course.id === id)) return false;
    for (const material of materials.filter((row) => row.courseId === id)) removeMockMaterial(material.id);
    removeMatching(courses, (row) => row.id === id);
    removeMatching(flashcards, (row) => row.courseId === id);
    removeMatching(quizzes, (row) => row.courseId === id);
    removeMatching(knowledgeGaps, (row) => row.courseId === id);
    for (const task of tasks) if (task.courseId === id) task.courseId = undefined;
    for (const entry of studyPlan) if (entry.courseId === id) {
      entry.courseId = undefined;
      entry.targetId = undefined;
    }
    for (const conversation of tutorConversations) {
      if (conversation.courseId === id) {
        conversation.courseId = null;
        conversation.readOnly = true;
        conversation.archivedAt ??= new Date().toISOString();
      }
    }
    return true;
  },

  async hasPendingMaterialCleanup() { return false; },
  async getPrivateStorageUsage() { return { bytes: privateBytesUsed(), pendingReconciliation: false }; },
  async retryMaterialCleanup() { return true; },

  async getLesson(id: string) {
    const lesson = lessons.find((l) => l.id === id);
    if (!lesson) throw new Error(`Lesson not found: ${id}`);
    return lesson;
  },

  async getLinkedLessonIds(materialIds) {
    return Object.fromEntries(materialIds.flatMap((materialId) => {
      const lesson = findLinkedLesson(materialId);
      return lesson ? [[materialId, lesson.id]] : [];
    }));
  },

  async getLessonForMaterial(materialId: string): Promise<Lesson | null> {
    return findLinkedLesson(materialId);
  },

  async createLesson(materialId: string, lesson: LessonResult): Promise<Lesson> {
    const material = materials.find((m) => m.id === materialId);
    if (!material) throw new Error(`Material not found: ${materialId}`);
    const existing = findLinkedLesson(materialId);
    if (existing) return existing;
    const created: Lesson = {
      id: `lesson-user-${++userLessonCount}`,
      courseId: material.courseId,
      materialId,
      title: lesson.title,
      summary: lesson.summary,
      estimatedMinutes: lesson.estimatedMinutes,
      sections: lesson.sections,
      flashcardCount: 0,
      source: "ai",
      createdAt: new Date().toISOString(),
    };
    lessons.unshift(created);
    return created;
  },

  async updateLesson(
    lessonId: string,
    lesson: LessonResult,
    source: "ai" | "ai_edited",
    onlyUnedited = false,
  ): Promise<boolean> {
    const existing = lessons.find((l) => l.id === lessonId);
    if (!existing || (onlyUnedited && existing.source !== "ai")) return false;
    existing.title = lesson.title;
    existing.summary = lesson.summary;
    existing.estimatedMinutes = lesson.estimatedMinutes;
    existing.sections = lesson.sections;
    existing.source = source;
    return true;
  },

  async getDueFlashcards(courseId?: string) {
    const now = new Date();
    return flashcards.filter(
      (f) =>
        new Date(f.srs.dueAt) <= now && (courseId ? f.courseId === courseId : true),
    );
  },

  async getLessonFlashcards(lessonId: string): Promise<Flashcard[]> {
    return flashcards.filter((f) => f.lessonId === lessonId);
  },

  async createFlashcards(lessonId: string, cards: FlashcardsResult["cards"]): Promise<void> {
    const lesson = lessons.find((l) => l.id === lessonId);
    if (!lesson) throw new Error(`Lesson not found: ${lessonId}`);
    flashcards.unshift(
      ...cards.map((card) => ({
        id: `card-user-${++userCardCount}`,
        courseId: lesson.courseId,
        lessonId,
        front: card.front,
        back: card.back,
        topic: card.topic,
        source: "ai" as const,
        srs: { ease: 2.5, intervalDays: 0, dueAt: new Date().toISOString(), reps: 0, lapses: 0 },
      })),
    );
  },

  async createManualFlashcard(lessonId, card) {
    const lesson = lessons.find((item) => item.id === lessonId);
    if (!lesson) throw new Error(`Lesson not found: ${lessonId}`);
    flashcards.unshift({
      ...card,
      id: `card-user-${++userCardCount}`,
      courseId: lesson.courseId,
      lessonId,
      source: "manual",
      srs: { ease: 2.5, intervalDays: 0, dueAt: new Date().toISOString(), reps: 0, lapses: 0 },
    });
  },

  async updateFlashcard(
    cardId: string,
    data: { front: string; back: string; topic: string },
  ): Promise<void> {
    const card = flashcards.find((f) => f.id === cardId);
    if (!card) throw new Error(`Flashcard not found: ${cardId}`);
    card.front = data.front;
    card.back = data.back;
    card.topic = data.topic;
    if (card.source === "ai") card.source = "ai_edited";
  },

  async deleteFlashcard(cardId: string): Promise<void> {
    const index = flashcards.findIndex((f) => f.id === cardId);
    if (index >= 0) flashcards.splice(index, 1);
  },

  async deleteAiFlashcardsByLesson(lessonId: string): Promise<void> {
    for (let i = flashcards.length - 1; i >= 0; i -= 1) {
      if (flashcards[i].lessonId === lessonId && flashcards[i].source === "ai") {
        flashcards.splice(i, 1);
      }
    }
  },

  async rateFlashcard(cardId: string, rating: SrsRating) {
    const card = flashcards.find((f) => f.id === cardId);
    if (!card) return false;
    const srs = card.srs;
    const ratedAt = new Date().toISOString();
    const wasDue = srs.dueAt <= ratedAt;
    if (rating === "again") {
      srs.lapses += 1;
      srs.ease = Math.max(1.3, srs.ease - 0.2);
      srs.intervalDays = 1;
      srs.dueAt = isoDate(0); // stays due today, like a relearning card
    } else if (rating === "hard") {
      srs.ease = Math.max(1.3, srs.ease - 0.15);
      srs.intervalDays = Math.max(1, Math.round(srs.intervalDays * 1.2));
      srs.dueAt = isoDate(srs.intervalDays);
    } else if (rating === "good") {
      srs.intervalDays = Math.max(1, Math.round(srs.intervalDays * srs.ease));
      srs.dueAt = isoDate(srs.intervalDays);
    } else {
      srs.ease += 0.15;
      srs.intervalDays = Math.max(1, Math.round(srs.intervalDays * srs.ease * 1.3));
      srs.dueAt = isoDate(srs.intervalDays);
    }
    srs.reps += 1;
    return Boolean(card.lessonId && wasDue && rating !== "again"
      && !flashcards.some((item) => item.lessonId === card.lessonId && item.srs.dueAt <= ratedAt)
      && completeMockPlan("flashcards", card.courseId, card.lessonId));
  },

  async getQuiz(id: string) {
    const quiz = quizzes.find((q) => q.id === id);
    if (!quiz) throw new Error(`Quiz not found: ${id}`);
    return quiz;
  },

  async getQuizForLesson(lessonId: string): Promise<Quiz | null> {
    return quizzes.find((q) => q.lessonId === lessonId) ?? null;
  },

  async createQuiz(lessonId: string, quiz: QuizResult): Promise<Quiz> {
    const lesson = lessons.find((l) => l.id === lessonId);
    if (!lesson) throw new Error(`Lesson not found: ${lessonId}`);
    const created: Quiz = {
      version: 0,
      id: `quiz-user-${++userQuizCount}`,
      courseId: lesson.courseId,
      lessonId,
      title: quiz.title,
      questions: quiz.questions.map((question, index) => ({ ...question, id: `${lessonId}-q${index + 1}` })),
      source: "ai",
    };
    quizzes.unshift(created);
    return created;
  },

  async updateQuiz(
    quizId: string,
    questions: Quiz["questions"],
    source: Quiz["source"],
    expectedVersion: number,
    title?: string,
  ): Promise<boolean> {
    const index = quizzes.findIndex((quiz) => quiz.id === quizId);
    const existing = quizzes[index];
    if (!existing || existing.version !== expectedVersion) return false;
    quizzes[index] = { ...existing, questions, source, title: title ?? existing.title, version: existing.version + 1 };
    return true;
  },

  async appendQuizQuestion(quizId, question) {
    const current = quizzes.find((quiz) => quiz.id === quizId);
    if (!current || current.questions.length >= QUIZ_QUESTION_LIMIT) return false;
    return this.updateQuiz(
      quizId,
      [...current.questions, question],
      current.source === "ai" ? "ai_edited" : current.source,
      current.version,
    );
  },

  async insertQuizAttempt(input: {
    quizId: string;
    quizVersion: number;
    courseId: string;
    scorePct: number;
    correctCount: number;
    totalCount: number;
    perQuestion: QuizAttempt["perQuestion"];
  }): Promise<QuizAttempt | null> {
    const quiz = quizzes.find((item) => item.id === input.quizId);
    if (!quiz || quiz.version !== input.quizVersion || quiz.courseId !== input.courseId) return null;
    const attempt: QuizAttempt = {
      id: `attempt-user-${++userQuizCount}`,
      quizId: input.quizId,
      courseId: input.courseId,
      scorePct: input.scorePct,
      correctCount: input.correctCount,
      totalCount: input.totalCount,
      perQuestion: input.perQuestion,
      completedAt: new Date().toISOString(),
    };
    userQuizAttempts.push(attempt);
    completeMockPlan("quiz", quiz.courseId, quiz.id);
    return attempt;
  },

  async recomputeGaps(courseId: string): Promise<void> {
    const candidates = deriveGaps(
      userQuizAttempts.filter((attempt) => attempt.courseId === courseId),
      { existing: knowledgeGaps },
    );
    for (const candidate of candidates) {
      const row = knowledgeGaps.find(
        (gap) => gap.courseId === candidate.courseId && gap.topic === candidate.topic,
      );
      if (row) {
        row.accuracyPct = candidate.accuracyPct;
        row.severity = candidate.severity;
        row.status = candidate.status;
        row.lastSeenAt = candidate.lastSeenAt;
      } else {
        knowledgeGaps.push({ id: `gap-user-${++userGapCount}`, ...candidate });
      }
    }
  },

  async getKnowledgeGaps(courseId?: string): Promise<KnowledgeGap[]> {
    return knowledgeGaps
      .filter((gap) => !courseId || gap.courseId === courseId)
      .sort((a, b) => a.accuracyPct - b.accuracyPct);
  },

  async getGap(gapId: string): Promise<KnowledgeGap | null> {
    return knowledgeGaps.find((gap) => gap.id === gapId) ?? null;
  },

  async setGapStatus(gapId: string, status: KnowledgeGap["status"]): Promise<void> {
    const gap = knowledgeGaps.find((row) => row.id === gapId);
    if (gap) gap.status = status;
  },

  async recordStudySession(input: {
    kind: SessionKind;
    elapsedMs: number;
    courseId?: string;
    lessonId?: string;
  }): Promise<StudySession> {
    const minutes = minutesFromElapsed(input.elapsedMs);
    const session: StudySession = {
      id: `ses-user-${++userSessionCount}`,
      courseId: input.courseId,
      kind: input.kind,
      startedAt: new Date(Date.now() - minutes * 60_000).toISOString(),
      minutes,
    };
    studySessions.push(session);
    if (input.kind === "lesson" && input.lessonId && input.courseId && input.elapsedMs >= LESSON_READ_MIN_MS
      && lessons.some((lesson) => lesson.id === input.lessonId && lesson.courseId === input.courseId)) {
      completeMockPlan("lesson", input.courseId, input.lessonId);
    }
    return session;
  },

  async awardXp(input: { source: XpSource; eventKey: string }): Promise<void> {
    // Same app-level double-award guard as the real provider (no unique
    // constraint on the ledger): one row per source + event key.
    const exists = xpLedger.some(
      (row) => row.source === input.source && row.description === input.eventKey,
    );
    if (exists) return;
    xpLedger.push({
      id: `xp-user-${++userXpCount}`,
      amount: XP_PER_SOURCE[input.source],
      source: input.source,
      description: input.eventKey,
      awardedAt: new Date().toISOString(),
    });
  },

  async getAchievements() {
    return deriveAchievements({
      sessions: studySessions.map((s) => ({ startedAt: s.startedAt, minutes: s.minutes })),
      quizAttempts: userQuizAttempts.map((a) => ({ completedAt: a.completedAt })),
      ledger: xpLedger.map((row) => ({ amount: row.amount, awardedAt: row.awardedAt })),
    });
  },

  async getReviewSuggestions(): Promise<ReviewSuggestion[]> {
    const dueCount = flashcards.filter((f) => new Date(f.srs.dueAt) <= new Date()).length;
    return [
      {
        id: "sug-gap-1",
        kind: "gap",
        values: {
          topic: "Chuỗi số dương: các tiêu chuẩn",
          pct: 42,
          severity: "high",
          course: courseName("course-calc2"),
        },
        href: `/review/flashcards?course=course-calc2&topic=${encodeURIComponent("Chuỗi số dương")}`,
      },
      {
        id: "sug-cards",
        kind: "due_cards",
        values: { count: dueCount, course: courseName("course-calc2") },
        href: "/review/flashcards",
      },
      {
        id: "sug-quiz",
        kind: "retake_quiz",
        values: { quizTitle: "Đồ thị và duyệt", pct: 58, course: courseName("course-dsa") },
        href: "/quiz/quiz-c2-graph",
      },
      {
        id: "sug-stale",
        kind: "stale",
        values: { quizTitle: "Chuỗi số", count: 8, course: courseName("course-calc2") },
        href: "/quiz/quiz-c1-ch1",
      },
    ];
  },

  async getTasks() {
    return tasks;
  },

  async saveTask(input: TaskInput) {
    if (input.courseId && !courses.some((course) => course.id === input.courseId)) return false;
    const fields = {
      courseId: input.courseId || undefined,
      title: input.title,
      deadline: input.deadline,
      priority: input.priority,
      difficulty: input.difficulty,
      estimatedMinutes: input.estimatedMinutes,
    };
    if (input.id) {
      const task = tasks.find((t) => t.id === input.id);
      if (!task) return false;
      Object.assign(task, fields);
      return true;
    }
    tasks.push({ ...fields, id: crypto.randomUUID(), status: "todo" });
    return true;
  },

  async deleteTask(taskId: string) {
    const index = tasks.findIndex((task) => task.id === taskId);
    if (index === -1) return false;
    tasks.splice(index, 1);
    return true;
  },

  async setTaskStatus(taskId: string, status: Task["status"]) {
    const task = tasks.find((t) => t.id === taskId);
    if (task) task.status = status;
  },

  async getStudyPlan() {
    return studyPlan;
  },

  async getStudyPlanTargets() {
    return mockPlanTargets();
  },

  async saveStudyPlanEntry(input: StudyPlanInput) {
    if (input.courseId && !courses.some((course) => course.id === input.courseId)) return false;
    if (input.targetId && !mockPlanTargets().some((target) =>
      target.id === input.targetId && target.activity === input.activity && target.courseId === input.courseId,
    )) return false;
    const { id, date, ...fields } = input;
    const [year, month, day] = date.split("-").map(Number);
    const values = { ...fields, date: new Date(year, month - 1, day).toISOString(), calendarDay: date };
    if (id) {
      const entry = studyPlan.find((item) => item.id === id && item.status !== "done");
      if (!entry) return false;
      if ((entry.calendarDay ?? studyPlanDay(new Date(entry.date))) !== date) entry.status = "planned";
      Object.assign(entry, values, { courseId: input.courseId, targetId: input.targetId });
    } else {
      studyPlan.push({ ...values, id: crypto.randomUUID(), status: "planned" });
    }
    return true;
  },

  async setPlanEntryStatus(entryId: string, status: StudyPlanEntry["status"]) {
    const entry = studyPlan.find((p) => p.id === entryId);
    if (entry && !entry.targetId && !entry.completedAutomatically) entry.status = status;
  },

  async getProgress(): Promise<ProgressData> {
    return {
      totals: {
        hoursThisWeek: Number(WEEK_HOURS.reduce((s, h) => s + h, 0).toFixed(1)),
        lessonsCompleted: studySessions.filter((s) => s.kind === "lesson").length,
        sessionsThisWeek: studySessions.length,
        accuracyPct: 47,
        cardsReviewed: 86,
        quizzesTaken: 12,
      },
      weeklyHours,
      accuracyTrend: [
        { label: "Tuần 1", pct: 38 },
        { label: "Tuần 2", pct: 41 },
        { label: "Tuần 3", pct: 44 },
        { label: "Tuần 4", pct: 42 },
        { label: "Tuần 5", pct: 47 },
      ],
      courseMastery: demoCourseProgress(),
      gaps: knowledgeGaps,
      recentSessions: studySessions,
    };
  },

  // ---------- tutor conversations (Phase 7) ----------

  async getTutorConversations(): Promise<TutorConversationList> {
    // last-touched order mirrors the real provider's updated_at-desc lists
    const newestFirst = [...tutorConversations].reverse();
    return {
      active: newestFirst.filter((c) => c.archivedAt === null),
      archived: newestFirst.filter((c) => c.archivedAt !== null),
    };
  },

  async getTutorConversation(id) {
    const { active, archived } = await this.getTutorConversations();
    return active.find((conversation) => conversation.id === id)
      ?? archived.find((conversation) => conversation.id === id)
      ?? null;
  },

  async searchTutorPassages() {
    return [];
  },

  async createTutorConversation(input: {
    courseId: string | null;
    title: string;
    messages: TutorConversationTurn[];
  }): Promise<TutorConversation> {
    // sliding-window cap: prune the oldest active rows to make room (archived exempt)
    const active = tutorConversations.filter((c) => c.archivedAt === null);
    const overflow = active.length + 1 - TUTOR_CONVERSATION_CAP;
    if (overflow > 0) {
      const doomed = new Set(active.slice(0, overflow).map((c) => c.id));
      for (let i = tutorConversations.length - 1; i >= 0; i--) {
        if (doomed.has(tutorConversations[i].id)) tutorConversations.splice(i, 1);
      }
    }
    const now = new Date().toISOString();
    const conversation: TutorConversation = {
      id: `tc-user-${++userConversationCount}`,
      courseId: input.courseId,
      title: input.title,
      messages: input.messages,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    tutorConversations.push(conversation);
    return conversation;
  },

  async appendTutorTurn(
    conversationId: string,
    turns: TutorConversationTurn[],
  ): Promise<TutorConversation> {
    const conversation = tutorConversations.find((c) => c.id === conversationId);
    if (!conversation) throw new Error(`Tutor conversation not found: ${conversationId}`);
    if (conversation.readOnly) throw new Error("Tutor conversation is read-only");
    conversation.messages = [...conversation.messages, ...turns];
    // sending a message in an archived conversation reactivates it
    conversation.archivedAt = null;
    conversation.updatedAt = new Date().toISOString();
    tutorConversations.splice(tutorConversations.indexOf(conversation), 1);
    tutorConversations.push(conversation);
    return conversation;
  },

  async renameTutorConversation(conversationId: string, title: string): Promise<void> {
    const conversation = tutorConversations.find((c) => c.id === conversationId);
    if (!conversation || conversation.readOnly) return;
    conversation.title = title;
    conversation.updatedAt = new Date().toISOString();
    tutorConversations.splice(tutorConversations.indexOf(conversation), 1);
    tutorConversations.push(conversation);
  },

  async setTutorConversationArchived(conversationId: string, archived: boolean): Promise<void> {
    const conversation = tutorConversations.find((c) => c.id === conversationId);
    if (!conversation || conversation.readOnly) return;
    conversation.archivedAt = archived ? new Date().toISOString() : null;
    conversation.updatedAt = new Date().toISOString();
    tutorConversations.splice(tutorConversations.indexOf(conversation), 1);
    tutorConversations.push(conversation);
  },

  async deleteTutorConversation(conversationId: string): Promise<void> {
    const idx = tutorConversations.findIndex((c) => c.id === conversationId && !c.readOnly);
    if (idx >= 0) tutorConversations.splice(idx, 1);
  },

  // ---- shared library (phase 9c): same wallet rules as the D1 provider ----

  async getLibraryCatalog() {
    const counts = new Map<string, number>();
    for (const doc of libraryDocuments) {
      counts.set(doc.schoolId, (counts.get(doc.schoolId) ?? 0) + 1);
    }
    return {
      schools: librarySchools.map((school) => ({ ...school, documentCount: counts.get(school.id) ?? 0 })),
      subjects: [...librarySubjects],
    };
  },

  async getLibraryDocuments(filter?: LibraryDocumentFilter, page?: LibraryDocumentPaging): Promise<LibraryDocumentCard[]> {
    const cursor = page?.cursor;
    const matches = libraryDocuments
      .filter(
        (doc) =>
          (!filter?.schoolId || doc.schoolId === filter.schoolId) &&
          (!filter?.subjectId || doc.subjectId === filter.subjectId) &&
          (!cursor || doc.createdAt < cursor.createdAt || (doc.createdAt === cursor.createdAt && doc.id < cursor.id)),
      )
      .sort((a, b) => {
        const [left, right] = a.createdAt === b.createdAt ? [a.id, b.id] : [a.createdAt, b.createdAt];
        if (left === right) return 0;
        return left > right ? -1 : 1;
      });
    return (page ? matches.slice(0, page.limit) : matches)
      .map((doc) => {
        // The browse card never carries the preview payloads.
        const card = { ...doc } as Partial<LibraryDocumentDetail>;
        delete card.text;
        delete card.previewHtml;
        delete card.pdfPageCount;
        return card as LibraryDocumentCard;
      });
  },

  async getLibraryDocument(id: string): Promise<LibraryDocumentDetail> {
    const doc = libraryDocuments.find((d) => d.id === id);
    if (!doc) throw new Error(`Library document not found: ${id}`);
    if (doc.type === "txt") return { ...doc, text: textExcerpt(doc.text ?? "") };
    if (doc.type === "docx") return { ...doc, previewHtml: docxExcerpt(doc.previewHtml, doc.text ?? "") };
    return doc;
  },

  async getLibraryPdfPage(): Promise<null> {
    return null;
  },

  async downloadLibraryDocument(id: string): Promise<LibraryDownloadResult> {
    const doc = libraryDocuments.find((d) => d.id === id);
    if (!doc) throw new Error(`Library document not found: ${id}`);

    const xp = xpLedger.reduce((total, row) => total + (row.source === "library_upload" ? row.amount : 0), 0);
    const level = levelFromXp(xp);
    const weekStartIso = dayIsoOf(startOfLocalWeek(new Date()).toISOString());
    const balanceBefore =
      libraryGrants.reduce((sum, g) => sum + g.amount, 0) - libraryDownloads.length;
    // The same clamp as the D1 provider: skip-whole while the headroom is too
    // small, never insert a reduced amount, never cross the cap.
    let headroom = Math.max(0, DOWNLOAD_CREDITS_CAP - balanceBefore);
    for (const grant of pendingDownloadGrants(level, weekStartIso)) {
      if (libraryGrants.some((g) => g.kind === grant.kind && g.periodKey === grant.periodKey)) continue;
      if (grant.amount > headroom) continue;
      libraryGrants.push({ kind: grant.kind, periodKey: grant.periodKey, amount: grant.amount });
      headroom -= grant.amount;
    }
    const balance =
      libraryGrants.reduce((sum, g) => sum + g.amount, 0) - libraryDownloads.length;
    if (balance < 1) {
      const wallet: DownloadWalletInfo = {
        balance,
        level,
        xp,
        xpToNextLevel: level < 10 ? level * 500 - xp : 0,
        nextLevelUpAmount: level < 10 ? levelUpBundleFor(level + 1) ?? 0 : 0,
        weeklyAmount: weeklyDripFor(level),
      };
      return { ok: false, reason: "insufficientCredits", wallet };
    }

    libraryDownloads.push({ documentId: id, downloadedAt: new Date().toISOString() });
    doc.downloadsCount += 1;
    // A data URL makes the txt download actually save a file in the demo;
    // docx/pdf have no bytes in mock mode, the URL is a placeholder.
    const url =
      doc.type === "txt"
        ? `data:text/plain;charset=utf-8,${encodeURIComponent(doc.text ?? "")}`
        : `mock://library/${id}`;
    return { ok: true, url };
  },

  async getDownloadWallet(): Promise<DownloadWalletInfo> {
    const xp = xpLedger.reduce((total, row) => total + (row.source === "library_upload" ? row.amount : 0), 0);
    const level = levelFromXp(xp);
    const weekStartIso = dayIsoOf(startOfLocalWeek(new Date()).toISOString());
    // The same lazy pass as the download flow above: idempotent by period key,
    // skipped in full when the headroom cannot hold the whole bundle.
    let headroom = Math.max(0, DOWNLOAD_CREDITS_CAP - (libraryGrants.reduce((sum, g) => sum + g.amount, 0) - libraryDownloads.length));
    for (const grant of pendingDownloadGrants(level, weekStartIso)) {
      if (libraryGrants.some((g) => g.kind === grant.kind && g.periodKey === grant.periodKey)) continue;
      if (grant.amount > headroom) continue;
      libraryGrants.push({ kind: grant.kind, periodKey: grant.periodKey, amount: grant.amount });
      headroom -= grant.amount;
    }
    return {
      balance: libraryGrants.reduce((sum, g) => sum + g.amount, 0) - libraryDownloads.length,
      level,
      xp,
      xpToNextLevel: level < 10 ? level * 500 - xp : 0,
      nextLevelUpAmount: level < 10 ? levelUpBundleFor(level + 1) ?? 0 : 0,
      weeklyAmount: weeklyDripFor(level),
    };
  },

  async reportLibraryDocument(id: string): Promise<void> {
    if (!libraryDocuments.some((d) => d.id === id)) {
      throw new Error(`Library document not found: ${id}`);
    }
    libraryReports.add(id);
  },

  async findLibraryDocumentByHash(fileHash: string): Promise<{ id: string } | null> {
    const doc = libraryDocuments.find((d) => d.fileHash === fileHash);
    return doc ? { id: doc.id } : null;
  },

  async createLibraryDocument(
    input: LibraryDocumentUploadInput,
  ): Promise<{ id: string; xpAwarded: boolean }> {
    // Same catalog existence probes as the D1 provider.
    const school = librarySchools.find((s) => s.id === input.schoolId);
    if (!school) throw new Error(`School not found: ${input.schoolId}`);
    const subject = librarySubjects.find((s) => s.id === input.subjectId);
    if (!subject) throw new Error(`Subject not found: ${input.subjectId}`);

    // The mock has no storage bucket: the upload step always succeeds.
    const id = `lib-user-${++userLibraryCount}`;
    libraryDocuments.push({
      id,
      title: input.title,
      type: input.type,
      wordCount: input.wordCount,
      downloadsCount: 0,
      schoolId: input.schoolId,
      schoolName: school.name,
      subjectId: input.subjectId,
      subjectName: subject.name,
      courseCode: input.courseCode,
      createdAt: new Date().toISOString(),
      fileHash: input.fileHash,
      ...(input.type === "txt" ? { text: input.rawText } : {}),
      ...(input.type === "docx" && input.previewHtml ? { previewHtml: input.previewHtml } : {}),
    });

    // The same amended XP rule: +10 while today's uploads are under the cap.
    // The cap counts only the demo user's own uploads (lib-user-*); the
    // seeded demo documents belong to other students.
    const dayStartIso = dayIsoOf(new Date().toISOString());
    const todaysCount = libraryDocuments.filter(
      (doc) => doc.id.startsWith("lib-user-") && dayIsoOf(doc.createdAt) === dayStartIso,
    ).length;
    let xpAwarded = false;
    if (todaysCount <= LIBRARY_UPLOAD_DAILY_CAP) {
      const exists = xpLedger.some(
        (row) => row.source === "library_upload" && row.description === `libup:${id}`,
      );
      if (!exists) {
        xpLedger.push({
          id: `xp-user-${++userXpCount}`,
          amount: XP_PER_SOURCE.library_upload,
          source: "library_upload",
          description: `libup:${id}`,
          awardedAt: new Date().toISOString(),
        });
      }
      xpAwarded = true;
    }
    return { id, xpAwarded };
  },
};

/** Canned tutor reply: mock mode has no gateway, the chat stays walkable. */
export function mockCannedTutorReply(): string {
  return "Chế độ demo chưa gọi AI thật. Ở chế độ thật, mình sẽ trả lời dựa trên phần phân tích tài liệu và dàn bài bài học của môn này: giải thích khái niệm, tạo câu hỏi ôn tập và chỉ ra những điểm dễ nhầm lẫn.";
}
