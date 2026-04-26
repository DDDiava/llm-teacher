import type {
  KnowledgeGraphOverview,
  KnowledgeGraphNodeCreateRequest,
  KnowledgeGraphNodeCreateResponse,
  KnowledgeNodeDetailResponse,
  KnowledgeSubgraphResponse,
} from "@/types/graph";
import type { CourseIngestionResponse } from "@/types/ingestion";
import type {
  CourseChapter,
  CourseContext,
  CourseDetail,
  CourseReaderPage,
  CourseSummary,
  EvidenceRecord,
  TeachingState,
} from "@/types/teaching";

type SuccessEnvelope<T> = {
  success: true;
  data: T;
};

type ErrorEnvelope = {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    retryable?: boolean;
  };
};

type TeacherApiEnvelope<T> = SuccessEnvelope<T> | ErrorEnvelope;

const teacherApiBaseUrl =
  process.env.NEXT_PUBLIC_PYTHON_API_BASE_URL ?? process.env.PYTHON_API_BASE_URL ?? "http://127.0.0.1:8001";
const teacherApiAuthToken = process.env.PYTHON_API_AUTH_TOKEN;

async function teacherApiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (teacherApiAuthToken) {
    headers.set("Authorization", `Bearer ${teacherApiAuthToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${teacherApiBaseUrl}${path}`, {
      cache: "no-store",
      ...init,
      headers,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown network error";
    throw new Error(`Teacher API 无法连接：${teacherApiBaseUrl}${path}（${reason}）`);
  }

  if (!response.ok) {
    throw new Error(`Teacher API request failed: ${response.status} ${response.statusText}`);
  }

  const payload = (await response.json()) as TeacherApiEnvelope<T>;
  if (!payload.success) {
    throw new Error(`Teacher API returned ${payload.error.code}: ${payload.error.message}`);
  }

  return payload.data;
}

async function teacherApiFetch<T>(path: string): Promise<T> {
  return teacherApiRequest<T>(path);
}

export function getCourses() {
  return teacherApiFetch<CourseSummary[]>("/api/v1/courses");
}

export function getCourse(courseId: string) {
  return teacherApiFetch<CourseDetail>(`/api/v1/courses/${courseId}`);
}

export function getCourseChapters(courseId: string) {
  return teacherApiFetch<CourseChapter[]>(`/api/v1/courses/${courseId}/chapters`);
}

export function getCourseContext(courseId: string) {
  return teacherApiFetch<CourseContext>(`/api/v1/courses/${courseId}/context`);
}

export function getCourseReaderPages(courseId: string) {
  return teacherApiFetch<CourseReaderPage[]>(`/api/v1/courses/${courseId}/reader-pages`);
}

export function getGraphOverview(courseId: string) {
  return teacherApiFetch<KnowledgeGraphOverview>(`/api/v1/courses/${courseId}/graph/overview`);
}

export function getSubgraph(courseId: string, nodeId?: string, depth?: number) {
  const params = new URLSearchParams();
  if (nodeId) {
    params.set("nodeId", nodeId);
  }
  if (depth) {
    params.set("depth", String(depth));
  }

  const query = params.toString() ? `?${params.toString()}` : "";
  return teacherApiFetch<KnowledgeSubgraphResponse>(`/api/v1/courses/${courseId}/graph/subgraph${query}`);
}

export function getNodeDetail(nodeId: string) {
  return teacherApiFetch<KnowledgeNodeDetailResponse>(`/api/v1/graph/nodes/${nodeId}`);
}

export function createKnowledgeGraphNode(courseId: string, payload: KnowledgeGraphNodeCreateRequest) {
  return teacherApiRequest<KnowledgeGraphNodeCreateResponse>(`/api/v1/courses/${courseId}/graph/nodes`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
}

export function searchEvidence(courseId: string, nodeId?: string) {
  const query = nodeId ? `?nodeId=${encodeURIComponent(nodeId)}` : "";
  return teacherApiFetch<{ items: EvidenceRecord[] }>(`/api/v1/courses/${courseId}/evidence/search${query}`);
}

export function getTeachingState() {
  return teacherApiFetch<TeachingState>("/api/v1/teaching-state");
}

export function uploadTextbookDocument(formData: FormData) {
  return teacherApiRequest<CourseIngestionResponse>("/api/v1/ingestion/textbook", {
    method: "POST",
    body: formData,
  });
}
