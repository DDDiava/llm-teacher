"use client";

import { useFrontendTool } from "@copilotkit/react-core";

import type { KnowledgeGraphEdgeType, KnowledgeGraphNodeCreateRequest, KnowledgeGraphNodeCreateResponse, KnowledgeGraphNodeType } from "@/types/graph";
import type { TeachingMode } from "@/types/teaching";

interface WorkspaceToolBridgeProps {
  onSetTeachingMode: (mode: TeachingMode) => void;
  onFocusNodeIds: (nodeIds: string[]) => void;
  onHighlightPath: (nodeIds: string[]) => void;
  onOpenEvidenceIds: (evidenceIds: string[]) => void;
  onAppendBlackboardNotes: (notes: string[]) => void;
  onSwitchGraphLayout: (layout: "force" | "dagre" | "radial") => void;
  onAddGraphNode: (payload: KnowledgeGraphNodeCreateRequest) => Promise<KnowledgeGraphNodeCreateResponse>;
}

export function WorkspaceToolBridge({
  onSetTeachingMode,
  onFocusNodeIds,
  onHighlightPath,
  onOpenEvidenceIds,
  onAppendBlackboardNotes,
  onSwitchGraphLayout,
  onAddGraphNode,
}: WorkspaceToolBridgeProps) {
  useFrontendTool({
    name: "setTeachingMode",
    description: "Switch the teaching mode badge and classroom status panel.",
    followUp: false,
    parameters: [
      {
        name: "mode",
        type: "string",
        enum: ["explain", "example", "probe", "summary"],
        required: true,
      },
    ],
    handler: async ({ mode }) => {
      onSetTeachingMode(mode);
      return `Teaching mode switched to ${mode}.`;
    },
  });

  useFrontendTool({
    name: "focusKnowledgeSubgraph",
    description: "Focus the workspace on a target set of graph nodes.",
    followUp: false,
    parameters: [
      {
        name: "nodeIds",
        type: "string[]",
        required: true,
      },
    ],
    handler: async ({ nodeIds }) => {
      onFocusNodeIds(nodeIds);
      return `Focused ${nodeIds.length} node(s).`;
    },
  });

  useFrontendTool({
    name: "highlightKnowledgePath",
    description: "Highlight a path inside the knowledge graph view.",
    followUp: false,
    parameters: [
      {
        name: "pathNodeIds",
        type: "string[]",
        required: true,
      },
    ],
    handler: async ({ pathNodeIds }) => {
      onHighlightPath(pathNodeIds);
      return `Highlighted ${pathNodeIds.length} path node(s).`;
    },
  });

  useFrontendTool({
    name: "openEvidenceCard",
    description: "Focus matching evidence cards in the evidence panel.",
    followUp: false,
    parameters: [
      {
        name: "evidenceIds",
        type: "string[]",
        required: true,
      },
    ],
    handler: async ({ evidenceIds }) => {
      onOpenEvidenceIds(evidenceIds);
      return `Opened ${evidenceIds.length} evidence card(s).`;
    },
  });

  useFrontendTool({
    name: "appendBlackboardNote",
    description: "Append one or more notes to the classroom blackboard.",
    followUp: false,
    parameters: [
      {
        name: "notes",
        type: "string[]",
        required: true,
      },
    ],
    handler: async ({ notes }) => {
      onAppendBlackboardNotes(notes);
      return `Added ${notes.length} blackboard note(s).`;
    },
  });

  useFrontendTool({
    name: "switchGraphLayout",
    description: "Switch the current graph layout preset.",
    followUp: false,
    parameters: [
      {
        name: "layout",
        type: "string",
        enum: ["force", "dagre", "radial"],
        required: true,
      },
    ],
    handler: async ({ layout }) => {
      onSwitchGraphLayout(layout);
      return `Graph layout switched to ${layout}.`;
    },
  });

  useFrontendTool({
    name: "addKnowledgeGraphNode",
    description: "Add a teacher-approved supplemental node to the current knowledge graph and connect it to an existing parent node.",
    followUp: false,
    parameters: [
      {
        name: "label",
        type: "string",
        required: true,
      },
      {
        name: "summary",
        type: "string",
        required: true,
      },
      {
        name: "nodeType",
        type: "string",
        enum: ["knowledge", "example", "exercise", "misconception", "objective"],
        required: true,
      },
      {
        name: "parentNodeId",
        type: "string",
        required: false,
      },
      {
        name: "relationType",
        type: "string",
        enum: ["contains", "prerequisite", "related_knowledge", "related_example", "related_exercise", "common_misconception", "supports_objective"],
        required: false,
      },
      {
        name: "evidenceIds",
        type: "string[]",
        required: false,
      },
    ],
    handler: async ({ label, summary, nodeType, parentNodeId, relationType, evidenceIds }) => {
      const response = await onAddGraphNode({
        label,
        summary,
        type: nodeType as KnowledgeGraphNodeType,
        parentNodeId: parentNodeId || undefined,
        relationType: relationType ? relationType as KnowledgeGraphEdgeType : undefined,
        evidenceIds: Array.isArray(evidenceIds) ? evidenceIds : [],
      });
      return `Added graph node ${response.node.label} (${response.node.id}).`;
    },
  });

  return null;
}
