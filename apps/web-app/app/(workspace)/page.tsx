import { WorkspaceClient } from "@/components/workspace/WorkspaceClient";
import { loadActiveWorkspaceData } from "@/lib/workspace/load-active-workspace";

export default async function WorkspacePage() {
  const { course, chapters, subgraph, evidenceItems, readerPages, teachingState, dataMode, copilotMode } =
    await loadActiveWorkspaceData();

  return (
    <WorkspaceClient
      course={course}
      chapters={chapters}
      subgraph={subgraph}
      teachingState={teachingState}
      evidenceItems={evidenceItems}
      readerPages={readerPages}
      dataMode={dataMode}
      copilotMode={copilotMode}
    />
  );
}
