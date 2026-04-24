import { GraphExplorerClient } from "@/components/graph/GraphExplorerClient";
import { loadActiveWorkspaceData } from "@/lib/workspace/load-active-workspace";

type GraphPageSearchParams = Record<string, string | string[] | undefined>;

function getSearchParamValue(searchParams: GraphPageSearchParams, key: string) {
  const value = searchParams[key];
  return Array.isArray(value) ? value[0] : value;
}

function parseGraphLayout(value: string | undefined) {
  return value === "dagre" || value === "radial" || value === "force" ? value : "force";
}

function parseGraphDepth(value: string | undefined) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 3;
  }
  return Math.min(Math.max(Math.trunc(parsed), 1), 3);
}

function parseHighlightedNodeIds(value: string | undefined) {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

interface GraphPageProps {
  searchParams?: Promise<GraphPageSearchParams>;
}

export default async function GraphPage({ searchParams }: GraphPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const focusNodeId = getSearchParamValue(resolvedSearchParams, "nodeId")?.trim() || null;
  const initialGraphLayout = parseGraphLayout(getSearchParamValue(resolvedSearchParams, "layout"));
  const graphDepth = parseGraphDepth(getSearchParamValue(resolvedSearchParams, "depth"));
  const initialHighlightedNodeIds = parseHighlightedNodeIds(getSearchParamValue(resolvedSearchParams, "highlight"));

  const { course, chapters, subgraph, teachingState, dataMode } = await loadActiveWorkspaceData({
    graphNodeId: focusNodeId,
    graphDepth,
  });

  return (
    <GraphExplorerClient
      course={course}
      chapters={chapters}
      subgraph={subgraph}
      teachingState={teachingState}
      dataMode={dataMode}
      initialFocusNodeId={focusNodeId}
      initialGraphLayout={initialGraphLayout}
      initialHighlightedNodeIds={initialHighlightedNodeIds}
    />
  );
}
