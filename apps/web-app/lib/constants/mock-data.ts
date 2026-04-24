import type { KnowledgeGraphOverview, KnowledgeNodeDetailResponse, KnowledgeSubgraphResponse } from "@/types/graph";
import type { CourseChapter, CourseContext, CourseDetail, CourseReaderPage, CourseSummary, EvidenceRecord, TeachingState } from "@/types/teaching";

export const demoCourseSummary: CourseSummary = {
  id: "software-requirements-analysis",
  name: "软件需求分析",
  description: "面向软件需求分析课程的前端优先课堂助教工作台。",
  chapterCount: 12,
  knowledgeNodeCount: 186,
};

export const demoCourseDetail: CourseDetail = {
  ...demoCourseSummary,
  recommendedEntryNodeIds: ["knowledge-001", "knowledge-002"],
};

export const demoCourseChapters: CourseChapter[] = [
  { id: "chapter-01", title: "需求边界", order: 1 },
  { id: "chapter-02", title: "用户角色与场景", order: 2 },
];

export const demoCourseContext: CourseContext = {
  courseId: demoCourseSummary.id,
  currentChapterId: "chapter-01",
  currentKnowledgeNodeId: "knowledge-001",
  recommendedEntryNodes: demoCourseDetail.recommendedEntryNodeIds,
};

export const demoSubgraph: KnowledgeSubgraphResponse = {
  courseId: demoCourseSummary.id,
  rootNodeIds: ["knowledge-001"],
  nodes: [
    {
      id: "chapter-01",
      type: "chapter",
      label: "需求边界",
      summary: "明确系统边界与外部环境。",
      courseId: demoCourseSummary.id,
    },
    {
      id: "knowledge-001",
      type: "knowledge",
      label: "系统边界",
      summary: "定义系统负责什么，不负责什么。",
      courseId: demoCourseSummary.id,
      chapterId: "chapter-01",
      evidenceIds: ["ev-001", "ev-002"],
    },
    {
      id: "misconception-001",
      type: "misconception",
      label: "把所有业务都算进系统内部",
      summary: "常见错误是把外部角色职责也并入系统范围。",
      courseId: demoCourseSummary.id,
      chapterId: "chapter-01",
    },
    {
      id: "example-001",
      type: "example",
      label: "在线选课系统边界示例",
      summary: "用在线选课系统说明系统边界划分。",
      courseId: demoCourseSummary.id,
      chapterId: "chapter-01",
    },
  ],
  edges: [
    {
      id: "edge-001",
      type: "contains",
      source: "chapter-01",
      target: "knowledge-001",
      label: "包含",
    },
    {
      id: "edge-002",
      type: "common_misconception",
      source: "knowledge-001",
      target: "misconception-001",
      label: "常见误区",
    },
    {
      id: "edge-003",
      type: "related_example",
      source: "knowledge-001",
      target: "example-001",
      label: "关联示例",
    },
  ],
  meta: {
    partial: true,
    depth: 1,
    generatedAt: "2026-04-22T10:00:00Z",
    relationTypes: ["contains", "common_misconception", "related_example"],
    nodeTypes: ["chapter", "knowledge", "misconception", "example"],
  },
};

export const demoGraphOverview: KnowledgeGraphOverview = {
  courseId: demoCourseSummary.id,
  nodeCount: 186,
  edgeCount: 312,
  chapterRoots: ["chapter-01", "chapter-02"],
  recommendedEntryNodes: demoCourseDetail.recommendedEntryNodeIds,
};

export const demoEvidence: EvidenceRecord[] = [
  {
    id: "ev-001",
    type: "textbook",
    title: "教材：系统边界定义",
    snippet: "系统边界用于界定系统职责与外部环境，避免把外部参与者职责错误地并入系统内部。",
    source: "教材第 12 页",
    relatedNodeIds: ["knowledge-001"],
  },
  {
    id: "ev-002",
    type: "lesson_note",
    title: "讲义：边界分析案例",
    snippet: "通过在线选课系统案例，可以清楚区分学生、教务系统与支付平台之间的职责边界。",
    source: "讲义第 3 节",
    relatedNodeIds: ["knowledge-001", "example-001"],
  },
];

export const demoReaderPages: CourseReaderPage[] = [];

export const demoTeachingState: TeachingState = {
  courseId: demoCourseSummary.id,
  chapterId: "chapter-01",
  currentNodeId: "knowledge-001",
  mode: "explain",
  recentQuestions: ["需求边界和系统边界有什么区别？"],
  suggestedQuestions: [
    "为什么系统边界总是容易画错？",
    "能不能给我一个在线选课系统的边界例子？",
    "这个知识点会关联到哪些常见误区？",
  ],
  blackboardSummary: [
    "系统边界用于界定系统内部职责与外部环境。",
    "边界划分错误会导致需求范围膨胀。",
  ],
};

export const demoBlackboardNotes = demoTeachingState.blackboardSummary;

export const demoNodeDetail: KnowledgeNodeDetailResponse = {
  node: demoSubgraph.nodes[1],
  prerequisites: [],
  downstreamNodeIds: [],
  relatedExampleIds: ["example-001"],
  relatedExerciseIds: [],
  misconceptionIds: ["misconception-001"],
  objectiveIds: [],
  recommendedEvidenceIds: ["ev-001", "ev-002"],
  commonQuestions: ["需求边界和系统边界有什么区别？"],
};
