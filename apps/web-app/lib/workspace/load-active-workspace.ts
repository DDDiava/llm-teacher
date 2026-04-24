import "server-only";

import { getCourse, getCourseChapters, getCourseReaderPages, getSubgraph, getTeachingState, searchEvidence } from "@/lib/api/teacher-api";
import { getCopilotRuntimeConfig } from "@/lib/copilot/runtime-config";
import {
  demoCourseChapters,
  demoCourseDetail,
  demoReaderPages,
  demoCourseSummary,
  demoEvidence,
  demoSubgraph,
  demoTeachingState,
} from "@/lib/constants/mock-data";

interface LoadActiveWorkspaceDataOptions {
  graphNodeId?: string | null;
  graphDepth?: number;
}

export async function loadActiveWorkspaceData(options: LoadActiveWorkspaceDataOptions = {}) {
  const courseId = demoCourseSummary.id;
  const copilotMode = getCopilotRuntimeConfig().mode;

  let dataMode: "live" | "fallback" = "live";
  let course = demoCourseDetail;
  let chapters = demoCourseChapters;
  let subgraph = demoSubgraph;
  let evidenceItems = demoEvidence;
  let readerPages = demoReaderPages;
  let teachingState = demoTeachingState;

  try {
    const liveTeachingState = await getTeachingState();
    const activeCourseId = liveTeachingState.courseId || courseId;
    const activeNodeId = options.graphNodeId?.trim() || liveTeachingState.currentNodeId;
    const graphDepth = options.graphDepth ?? 3;

    const liveSubgraphRequest = getSubgraph(activeCourseId, activeNodeId, graphDepth).catch((error) => {
      console.error("[workspace] failed to load focused graph subgraph, retrying course default", error);
      return getSubgraph(activeCourseId, undefined, graphDepth);
    });

    const [liveCourse, liveChapters, liveSubgraph, liveEvidence, liveReaderPages] = await Promise.allSettled([
      getCourse(activeCourseId),
      getCourseChapters(activeCourseId),
      liveSubgraphRequest,
      searchEvidence(activeCourseId),
      getCourseReaderPages(activeCourseId),
    ]);

    let hasPartialFailure = false;

    if (liveCourse.status === "fulfilled") {
      course = liveCourse.value;
    } else {
      hasPartialFailure = true;
      console.error("[workspace] failed to load live course data", liveCourse.reason);
    }

    if (liveChapters.status === "fulfilled") {
      chapters = liveChapters.value;
    } else {
      hasPartialFailure = true;
      console.error("[workspace] failed to load live chapter data", liveChapters.reason);
    }

    if (liveSubgraph.status === "fulfilled") {
      subgraph = liveSubgraph.value;
    } else {
      hasPartialFailure = true;
      console.error("[workspace] failed to load live graph data", liveSubgraph.reason);
    }

    if (liveEvidence.status === "fulfilled") {
      evidenceItems = liveEvidence.value.items;
    } else {
      hasPartialFailure = true;
      console.error("[workspace] failed to load live evidence data", liveEvidence.reason);
    }

    if (liveReaderPages.status === "fulfilled") {
      readerPages = liveReaderPages.value;
    } else {
      hasPartialFailure = true;
      console.error("[workspace] failed to load live reader pages", liveReaderPages.reason);
    }

    teachingState = liveTeachingState;
    dataMode = hasPartialFailure ? "fallback" : "live";
  } catch (error) {
    console.error("[workspace] failed to load live teacher api data, falling back to fixtures", error);
    dataMode = "fallback";
  }

  return {
    course,
    chapters,
    subgraph,
    evidenceItems,
    readerPages,
    teachingState,
    dataMode,
    copilotMode,
  };
}
