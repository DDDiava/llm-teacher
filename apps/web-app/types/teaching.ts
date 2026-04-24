export type TeachingMode = "explain" | "example" | "probe" | "summary";

export interface TeachingState {
  courseId: string;
  chapterId: string;
  currentNodeId: string;
  mode: TeachingMode;
  recentQuestions: string[];
  suggestedQuestions: string[];
  blackboardSummary: string[];
}

export type EvidenceType =
  | "textbook"
  | "slides"
  | "lesson_note"
  | "case_material"
  | "exercise_material"
  | "qa_note";

export interface EvidenceRecord {
  id: string;
  type: EvidenceType;
  title: string;
  snippet: string;
  content?: string | null;
  source: string;
  courseId?: string;
  chapterId?: string | null;
  relatedNodeIds: string[];
  metadata?: Record<string, unknown>;
}

export interface CourseSummary {
  id: string;
  name: string;
  description: string;
  chapterCount: number;
  knowledgeNodeCount: number;
}

export interface CourseDetail extends CourseSummary {
  recommendedEntryNodeIds: string[];
}

export interface CourseReaderPage {
  id: string;
  title: string;
  content: string;
  order: number;
  pageNumber?: number | null;
  source?: string | null;
}

export interface CourseChapter {
  id: string;
  title: string;
  order: number;
}

export interface CourseContext {
  courseId: string;
  currentChapterId: string;
  currentKnowledgeNodeId: string;
  recommendedEntryNodes: string[];
}
