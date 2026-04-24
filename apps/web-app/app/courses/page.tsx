import Link from "next/link";

import { getCourses } from "@/lib/api/teacher-api";
import { demoCourseSummary } from "@/lib/constants/mock-data";
import type { CourseSummary } from "@/types/teaching";

export default async function CoursesPage() {
  let courses: CourseSummary[] = [demoCourseSummary];
  let dataMode: "live" | "fallback" = "live";

  try {
    courses = await getCourses();
  } catch {
    dataMode = "fallback";
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-6 px-6 py-10">
      <div className="space-y-2">
        <p className="text-sm uppercase tracking-[0.28em] text-sky-600">Course switchboard</p>
        <h1 className="text-4xl font-semibold text-slate-900">选择课堂助教工作台课程</h1>
        <p className="max-w-2xl text-sm text-slate-600">
          当前已经优先尝试读取 Teacher API；如果后端尚未启动，会自动回退到设计期样例数据。
        </p>
        <p className="text-xs uppercase tracking-[0.22em] text-slate-400">Data mode · {dataMode}</p>
        <div className="pt-2">
          <Link
            href="/ingest"
            className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-4 py-2 text-sm font-medium text-sky-700 transition hover:border-sky-300 hover:bg-sky-100"
          >
            导入教材 / 建立 RAG 数据
          </Link>
        </div>
      </div>

      {courses.map((course) => (
        <Link
          key={course.id}
          href={`/courses/${course.id}/overview`}
          className="rounded-[28px] border border-slate-200 bg-white/92 p-6 shadow-sm transition hover:border-sky-300"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl font-semibold text-slate-900">{course.name}</h2>
              <p className="mt-2 text-sm text-slate-600">{course.description}</p>
            </div>
            <span className="rounded-full bg-sky-100 px-3 py-1 text-xs font-medium text-sky-800">
              推荐课程
            </span>
          </div>
          <div className="mt-6 flex gap-4 text-sm text-slate-500">
            <span>{course.chapterCount} chapters</span>
            <span>{course.knowledgeNodeCount} knowledge nodes</span>
          </div>
        </Link>
      ))}
    </main>
  );
}
