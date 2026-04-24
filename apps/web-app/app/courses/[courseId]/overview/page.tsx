import Link from "next/link";

import { getCourse, getGraphOverview } from "@/lib/api/teacher-api";
import { demoCourseDetail, demoGraphOverview } from "@/lib/constants/mock-data";

interface CourseOverviewPageProps {
  params: Promise<{
    courseId: string;
  }>;
}

export default async function CourseOverviewPage({ params }: CourseOverviewPageProps) {
  const { courseId } = await params;

  let course = demoCourseDetail;
  let overview = demoGraphOverview;
  let dataMode: "live" | "fallback" = "live";

  try {
    const [liveCourse, liveOverview] = await Promise.all([getCourse(courseId), getGraphOverview(courseId)]);
    course = liveCourse;
    overview = liveOverview;
  } catch {
    dataMode = "fallback";
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-6 py-10">
      <div className="space-y-3">
        <p className="text-sm uppercase tracking-[0.28em] text-sky-600">Course overview</p>
        <h1 className="text-4xl font-semibold text-slate-900">{course.name}</h1>
        <p className="max-w-3xl text-sm text-slate-600">{course.description}</p>
        <p className="text-xs uppercase tracking-[0.22em] text-slate-400">Data mode · {dataMode}</p>
      </div>

      <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="rounded-[28px] border border-slate-200 bg-white/92 p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-slate-900">章节与图谱摘要</h2>
          <ul className="mt-4 space-y-3 text-sm text-slate-600">
            <li>推荐入口节点：{overview.recommendedEntryNodes.join(", ")}</li>
            <li>图谱节点数：{overview.nodeCount}</li>
            <li>图谱关系数：{overview.edgeCount}</li>
            <li>章节根节点：{overview.chapterRoots.join(", ")}</li>
          </ul>
        </div>

        <div className="rounded-[28px] border border-slate-200 bg-white/92 p-6 shadow-sm">
          <h2 className="text-xl font-semibold text-slate-900">下一步</h2>
          <p className="mt-3 text-sm text-slate-600">
            直接进入课堂助教工作台，体验聊天、图谱、证据和黑板联动的主界面骨架。
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex rounded-full bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-500"
          >
            进入工作台
          </Link>
        </div>
      </section>
    </main>
  );
}
