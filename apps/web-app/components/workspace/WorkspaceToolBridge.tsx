"use client";

import { useFrontendTool } from "@copilotkit/react-core";

import type { TeachingMode } from "@/types/teaching";

interface WorkspaceToolBridgeProps {
  onSetTeachingMode: (mode: TeachingMode) => void;
  onFocusNodeIds: (nodeIds: string[]) => void;
  onHighlightPath: (nodeIds: string[]) => void;
  onOpenEvidenceIds: (evidenceIds: string[]) => void;
  onAppendBlackboardNotes: (notes: string[]) => void;
  onSwitchGraphLayout: (layout: "force" | "dagre" | "radial") => void;
}

export function WorkspaceToolBridge({
  onSetTeachingMode,
  onFocusNodeIds,
  onHighlightPath,
  onOpenEvidenceIds,
  onAppendBlackboardNotes,
  onSwitchGraphLayout,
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

  return null;
}