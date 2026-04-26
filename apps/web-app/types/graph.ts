export type KnowledgeGraphNodeType =
  | "course"
  | "chapter"
  | "knowledge"
  | "example"
  | "exercise"
  | "misconception"
  | "objective";

export type KnowledgeGraphEdgeType =
  | "contains"
  | "prerequisite"
  | "related_knowledge"
  | "related_example"
  | "related_exercise"
  | "common_misconception"
  | "supports_objective";

export interface KnowledgeGraphNode {
  id: string;
  type: KnowledgeGraphNodeType;
  label: string;
  summary: string;
  courseId: string;
  chapterId?: string;
  evidenceIds?: string[];
}

export interface KnowledgeGraphEdge {
  id: string;
  type: KnowledgeGraphEdgeType;
  source: string;
  target: string;
  label?: string;
}

export interface KnowledgeSubgraphResponse {
  courseId: string;
  rootNodeIds: string[];
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  meta: {
    partial: boolean;
    depth: number;
    generatedAt: string;
    relationTypes?: KnowledgeGraphEdgeType[];
    nodeTypes?: KnowledgeGraphNodeType[];
  };
}

export interface KnowledgeGraphOverview {
  courseId: string;
  nodeCount: number;
  edgeCount: number;
  chapterRoots: string[];
  recommendedEntryNodes: string[];
}

export interface KnowledgeNodeDetailResponse {
  node: KnowledgeGraphNode;
  prerequisites: string[];
  downstreamNodeIds: string[];
  relatedExampleIds: string[];
  relatedExerciseIds: string[];
  misconceptionIds: string[];
  objectiveIds: string[];
  recommendedEvidenceIds: string[];
  commonQuestions?: string[];
}

export interface KnowledgeGraphNodeCreateRequest {
  label: string;
  summary?: string;
  type?: KnowledgeGraphNodeType;
  parentNodeId?: string | null;
  relationType?: KnowledgeGraphEdgeType | null;
  evidenceIds?: string[];
}

export interface KnowledgeGraphNodeCreateResponse {
  node: KnowledgeGraphNode;
  edge?: KnowledgeGraphEdge | null;
  subgraph: KnowledgeSubgraphResponse;
}
