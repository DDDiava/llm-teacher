export interface UploadedDocumentSummary {
  filename: string;
  contentType?: string | null;
  characterCount: number;
  chunkCount: number;
}

export interface CourseIngestionResponse {
  courseId: string;
  courseName: string;
  chapterCount: number;
  knowledgeNodeCount: number;
  evidenceCount: number;
  vectorRecordCount: number;
  sourceDocument: UploadedDocumentSummary;
  nextCourseOverviewPath: string;
  nextWorkspacePath: string;
}
