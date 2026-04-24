"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BookUp, Database, FileText, LoaderCircle, Sparkles, Waypoints } from "lucide-react";

import { uploadTextbookDocument } from "@/lib/api/teacher-api";
import type { CourseIngestionResponse } from "@/types/ingestion";

const SUPPORTED_FORMATS = [".txt", ".md", ".pdf", ".docx"];

export default function IngestPage() {
  const [file, setFile] = useState<File | null>(null);
  const [courseName, setCourseName] = useState("");
  const [courseId, setCourseId] = useState("");
  const [description, setDescription] = useState("");
  const [chapterTitle, setChapterTitle] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<CourseIngestionResponse | null>(null);

  const inferredCourseName = useMemo(() => {
    if (!file) return "";
    return file.name.replace(/\.[^.]+$/, "");
  }, [file]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      setErrorMessage("请先选择一个教材文件。\n");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setResult(null);

    try {
      const formData = new FormData();
      formData.set("file", file);
      formData.set("courseName", (courseName || inferredCourseName).trim());
      if (courseId.trim()) formData.set("courseId", courseId.trim());
      if (description.trim()) formData.set("description", description.trim());
      if (chapterTitle.trim()) formData.set("chapterTitle", chapterTitle.trim());

      const response = await uploadTextbookDocument(formData);
      setResult(response);
    } catch (error) {
      const message = error instanceof Error ? error.message : "教材导入失败，请稍后重试。";
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 px-6 py-10">
      <section className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-[28px] border border-slate-200 bg-white/95 p-8 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-sky-100 p-3 text-sky-700">
              <BookUp className="size-6" />
            </div>
            <div className="space-y-3">
              <p className="text-sm uppercase tracking-[0.28em] text-sky-600">Textbook ingestion</p>
              <h1 className="text-4xl font-semibold tracking-tight text-slate-900">导入教材并建立分片 / 向量索引</h1>
              <p className="max-w-3xl text-sm leading-7 text-slate-600">
                上传教材原文后，后端会自动完成文本抽取、分片、知识点节点生成，以及基于硅基流动 Embeddings 的向量化处理；chunk 文本与 embedding 会分离写入独立运行时文件。
                其中 PDF 会优先通过 PyMuPDF4LLM 转成更适合 LLM / RAG 的 Markdown 文本结构，减少“抽出来像乱码天书”的概率。
                完成后，工作台正文、证据检索和后续 RAG 检索就能读取真实教材数据，而不再只是设计期 mock。
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-8 space-y-6">
            <div className="rounded-3xl border border-dashed border-slate-300 bg-slate-50/80 p-6">
              <label className="block text-sm font-semibold text-slate-800">教材文件</label>
              <p className="mt-2 text-sm text-slate-500">支持 {SUPPORTED_FORMATS.join(" / ")}；PDF 将使用 PyMuPDF4LLM 做 Markdown 抽取。</p>
              <input
                type="file"
                accept={SUPPORTED_FORMATS.join(",")}
                className="mt-4 block w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 file:mr-4 file:rounded-full file:border-0 file:bg-sky-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-sky-700"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
              {file ? <p className="mt-3 text-sm text-slate-600">已选择：{file.name}</p> : null}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-2 text-sm text-slate-700">
                <span className="font-medium">课程名称</span>
                <input
                  value={courseName}
                  onChange={(event) => setCourseName(event.target.value)}
                  placeholder={inferredCourseName || "例如：软件需求分析"}
                  className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none transition focus:border-sky-400"
                />
              </label>
              <label className="space-y-2 text-sm text-slate-700">
                <span className="font-medium">课程 ID（可选）</span>
                <input
                  value={courseId}
                  onChange={(event) => setCourseId(event.target.value)}
                  placeholder="例如：software-requirements-analysis"
                  className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none transition focus:border-sky-400"
                />
              </label>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-2 text-sm text-slate-700">
                <span className="font-medium">章节标题（可选）</span>
                <input
                  value={chapterTitle}
                  onChange={(event) => setChapterTitle(event.target.value)}
                  placeholder="例如：第一章 绪论"
                  className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none transition focus:border-sky-400"
                />
              </label>
              <label className="space-y-2 text-sm text-slate-700">
                <span className="font-medium">课程描述（可选）</span>
                <input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="一句话描述教材用途"
                  className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 outline-none transition focus:border-sky-400"
                />
              </label>
            </div>

            {errorMessage ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{errorMessage}</div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-full bg-sky-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-400"
              >
                {isSubmitting ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                {isSubmitting ? "正在上传、分片并生成向量..." : "开始导入教材"}
              </button>
              <Link href="/courses" className="rounded-full border border-slate-200 px-5 py-3 text-sm font-medium text-slate-700 transition hover:border-sky-200 hover:text-sky-700">
                返回课程列表
              </Link>
            </div>
          </form>
        </div>

        <aside className="space-y-5">
          <div className="rounded-[28px] border border-slate-200 bg-white/95 p-6 shadow-sm">
            <div className="flex items-center gap-3 text-slate-900">
              <Database className="size-5 text-sky-600" />
              <h2 className="text-lg font-semibold">导入后会发生什么</h2>
            </div>
            <ol className="mt-4 space-y-3 text-sm leading-7 text-slate-600">
              <li>1. 抽取教材原文（txt / md 直接读取，pdf 走 PyMuPDF4LLM，docx 走结构化解析）</li>
              <li>2. 自动按标题层级自适应分片（阈值 600 → 400 → 200，必要时再启用 LLM 细分）并生成知识点节点</li>
              <li>3. 调用硅基流动 Embeddings 建立向量索引</li>
              <li>4. 将课程主数据写入 bundle，并把 chunk / embedding 结果拆分到独立 sidecar 文件</li>
              <li>5. 工作台与知识图谱页面优先读取这份真实数据</li>
            </ol>
          </div>

          <div className="rounded-[28px] border border-slate-200 bg-white/95 p-6 shadow-sm">
            <div className="flex items-center gap-3 text-slate-900">
              <Waypoints className="size-5 text-sky-600" />
              <h2 className="text-lg font-semibold">RAG 就绪条件</h2>
            </div>
            <p className="mt-4 text-sm leading-7 text-slate-600">
              只要导入成功，后端就会分别保存 chunk 文本文件与 embedding 文件。之后证据搜索接口将优先执行向量相似度检索，而不是仅靠关键字包含关系。
            </p>
          </div>

          {result ? (
            <div className="rounded-[28px] border border-emerald-200 bg-emerald-50/80 p-6 shadow-sm">
              <div className="flex items-center gap-3 text-emerald-900">
                <FileText className="size-5" />
                <h2 className="text-lg font-semibold">导入完成</h2>
              </div>
              <div className="mt-4 space-y-2 text-sm text-emerald-900/90">
                <p>课程：{result.courseName}</p>
                <p>教材字符数：{result.sourceDocument.characterCount}</p>
                <p>分片数量：{result.sourceDocument.chunkCount}</p>
                <p>知识点数量：{result.knowledgeNodeCount}</p>
                <p>证据条目：{result.evidenceCount}</p>
                <p>向量记录：{result.vectorRecordCount}</p>
              </div>
              <div className="mt-5 flex flex-wrap gap-3">
                <a href={result.nextCourseOverviewPath} className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500">
                  查看课程概览
                </a>
                <a href={result.nextWorkspacePath} className="rounded-full border border-emerald-300 px-4 py-2 text-sm font-medium text-emerald-900 transition hover:border-emerald-400">
                  打开工作台
                </a>
              </div>
            </div>
          ) : null}
        </aside>
      </section>
    </main>
  );
}
