# MVP 开发计划（草案 v0.1）

## 1. 目标

本计划用于把当前架构设计落地为**可执行的第一阶段开发方案**。

当前 MVP 的核心目标不是追求功能堆叠，而是尽快做出一个：

- 前端效果足够好
- CopilotKit 交互完整
- 知识图谱可视化可用
- 教学后端主链路打通
- 可用于内部演示和后续迭代的课堂助教工作台

---

## 1.1 当前代码状态

当前仓库已经实现了第一版可演示骨架：

- `apps/web-app` 已有 Next.js App Router 工程、课程页、课程概览页、教材导入页、阅读优先工作台和独立 3D 图谱页。
- 主工作台当前不是三栏常驻布局，而是 `ChapterReaderPanel` 主阅读区 + 浮动入口 + Copilot 右侧抽屉。
- CopilotKit Runtime 已在 `/api/copilotkit` 接入，当前使用 OpenAI-compatible `BuiltInAgent`，并注册了可见 UI 状态变化的 frontend tools。
- `apps/teacher-api` 已提供课程、章节、reader pages、图谱、证据、教学状态和教材导入接口。
- 教材导入已经支持 txt / md / pdf / docx，其中 PDF 通过 PyMuPDF4LLM 提取 Markdown，并生成 course bundle、chunks、embeddings sidecar。
- `services/knowledge-worker` 目前是轻量 demo pipeline，真实入库主链路在 `teacher-api`。

因此后续计划应围绕“把已有骨架做稳、补真实 Agent 编排和联动细节”推进，而不是重复搭建初始脚手架。

## 2. MVP 范围

## 2.1 必做范围

### 前端工作台

- Next.js 主工程
- 统一设计系统
- CopilotKit Provider 与聊天主界面
- 阅读优先工作台布局
- Copilot 右侧聊天抽屉
- 独立 3D 知识图谱页面
- 证据卡片与课堂状态面板
- 黑板式总结区域
- 教材正文 reader pages 与翻页阅读体验

### 智能体与业务后端

- Copilot Runtime 接入
- Teacher API 基础工程
- LLM API 适配
- 课程上下文管理
- 教学动作分类（解释 / 举例 / 追问 / 总结）
- 检索编排
- 后续待补：Python Teacher Agent 聊天编排入口，目前 runtime 直接使用内置 LLM agent

### 知识图谱与检索

- 课程图谱数据模型
- 图谱数据读取 API
- 向量检索基础能力
- 图谱检索 + 语义检索融合排序
- 证据返回结构
- 教材导入生成图谱节点、证据、chunk、embedding 运行时数据

## 2.2 暂不进入 MVP 的内容

- 微调模型训练闭环
- 数字人组件接入
- 多 Agent 协作复杂编排
- 复杂语音唤醒与多说话人检测
- 完整课堂录制与回放
- 远程控制中台

---

## 3. 交付成果

MVP 阶段结束时，至少应交付：

1. 一个可运行的前端工作台
2. 一个可对接 CopilotKit Runtime 的后端 Agent 入口
3. 一套可视化知识图谱页面与联动交互
4. 一套基础课程数据与图谱样例
5. 一组可演示的课堂问答流程
6. 一套基础文档（架构、页面、接口、开发计划）

---

## 4. 建议仓库结构

```text
llm-teacher/
├─ docs/
│  ├─ 01-总体架构设计.md
│  ├─ 02-数字人接入方案.md
│  ├─ 03-前端体验与知识图谱可视化设计.md
│  ├─ 04-MVP开发计划.md
│  ├─ 05-前端页面与组件清单.md
│  └─ 06-接口设计文档.md
├─ apps/
│  ├─ web-app/                 # Next.js + CopilotKit 前端
│  └─ teacher-api/             # FastAPI 核心业务后端
├─ services/
│  └─ knowledge-worker/        # 当前为 demo worker；真实入库主链路暂在 teacher-api
├─ packages/
│  ├─ ui/                      # 设计系统与共享前端组件（可选）
│  ├─ graph-types/             # 图谱/证据/教学状态类型（可选）
│  └─ config/                  # 共享配置（可选）
├─ data/
│  ├─ raw/                     # 原始教学资源
│  ├─ processed/               # 切片、清洗结果
│  └─ seed/                    # 样例课程数据
└─ .trellis/
```

如果初期不想引入 monorepo 复杂度，也可以先简化为：

```text
llm-teacher/
├─ web-app/
├─ teacher-api/
├─ knowledge-worker/
├─ docs/
└─ data/
```

建议首版以**简单清晰优先**，不要一上来为“未来可能很大”付出组织复杂度。

---

## 5. 阶段拆分

## Phase 0：项目骨架与设计冻结

目标：把“方向讨论”冻结成“可以开工”的基线。

任务：

- 完成核心设计文档
- 确认技术栈
- 确认知识图谱可视化当前路线为 `react-force-graph-3d`
- 确认当前运行时链路：业务数据 `Web App -> Teacher API`，聊天 `CopilotKit -> Runtime -> BuiltInAgent`
- 确认数据样例来源

完成标准：

- 文档达到可开发级别
- 目录结构与模块边界清楚

## Phase 1：前端工作台框架

目标：先做出一个漂亮、清晰、可扩展的前端工作台壳子。

任务：

- `web-app` 已初始化
- 已接入 Tailwind、lucide、Framer Motion、React Markdown、CopilotKit
- 已搭建阅读优先工作台页面骨架
- 已接入 CopilotKit Provider 和 runtime fallback 判断
- 已定义页面级状态结构，集中在 `WorkspaceClient`
- 后续重点：拆分可复用 hooks、补交互边界和错误态

完成标准：

- 页面视觉框架基本完成
- 基础布局和交互框架可用
- 已能挂 Teacher API 或 fallback fixture 数据

> 备注：如果进入实际前端编码，此阶段应优先使用 **Gemini 3.1 Pro**。

## Phase 2：知识图谱可视化

目标：把图谱真正做成核心交互对象。

任务：

- 当前已接入 `react-force-graph-3d`
- 已实现 3D 节点与边渲染
- 已实现节点点击聚焦、hover 高亮、布局切换
- 待补：节点详情抽屉、过滤器、证据面板重新接回图谱页、路径语义高亮

完成标准：

- 图谱可浏览、可点击、可联动
- 聊天与图谱之间已具备初步闭环

## Phase 3：Teacher API 与 LLM 主链路

目标：打通真正的教学问答链路。

任务：

- `teacher-api` 已初始化
- 已提供课程、章节、reader pages、节点、子图、证据、教学状态接口
- 已提供 SiliconFlow/OpenAI-compatible LLM 与 embedding 客户端
- 已提供教材导入和运行时 bundle 写入
- 待补：独立 Teacher Agent 编排接口，以及 Runtime 到 Teacher API agent 的代理

完成标准：

- 前端可以提交问题并获得真实回答
- 回答能带动图谱与证据联动

## Phase 4：知识检索与教学增强

目标：从“能问答”提升到“更像教学助教”。

任务：

- 融合图谱检索与语义检索
- 引入黑板总结与建议问题
- 优化证据排序
- 优化当前讲解子图聚焦逻辑

完成标准：

- 问答质量与教学引导性提升
- 前端呈现更像真正课堂助教

---

## 6. 模块优先级

建议按以下优先级推进：

### P0（最优先）

- `web-app` 基础工作台
- CopilotKit 接入
- 3D 知识图谱页面
- Teacher API 基础骨架
- 教材导入与 reader pages

### P1（高优先）

- 证据联动
- 教学状态面板
- 混合检索
- 课堂黑板总结
- Runtime 到 Python Teacher Agent 的真实业务编排

### P2（后续增强）

- 语音输入输出
- 更复杂的教学策略
- 指标采集
- 数字人组件预留位优化

### P3（二期）

- 数字人前端组件
- Avatar 会话服务
- 更强多模态能力

---

## 7. 角色分工建议

如果按模块分工，建议拆成：

### 前端方向

负责：

- 页面布局
- 设计系统
- CopilotKit 集成
- 图谱可视化
- 证据卡片与交互联动

### 后端方向

负责：

- Teacher API
- 检索编排
- LLM Gateway
- 课程数据接口

### 数据/知识方向

负责：

- 教学资源清洗
- 图谱建模
- 节点关系定义
- 检索数据构造

---

## 8. 验收标准

MVP 的验收不看“功能数量”，而看以下几个核心指标是否成立：

### 体验验收

- 首页观感专业，不像临时拼接页面
- 聊天、图谱、证据三者联动顺畅
- 知识图谱可交互而非静态摆件

### 功能验收

- 用户能提问并获得回答
- 回答能高亮关联知识节点
- 能打开对应证据卡片
- 能看到当前教学模式与课堂总结

### 架构验收

- 前后端边界清楚
- Runtime 与 Teacher API 职责清楚
- 二期数字人接入不会破坏主链路

---

## 9. 风险与应对

## 风险 1：前端太重，后端迟迟不通

应对：

- 先做 UI 壳子，但尽快准备最小真实数据接口
- 避免前端长期依赖假数据

## 风险 2：图谱可视化做成展示图，无法交互

应对：

- 从第一版就定义交互能力，而非只画节点和边
- 每个图谱动作都要有具体用户价值

## 风险 3：CopilotKit 只成了聊天框皮肤

应对：

- 明确把 `useFrontendTool` 用于驱动图谱与黑板联动
- 让前端动作成为助教体验的一部分

## 风险 4：数字人再次挤占资源

应对：

- 在计划中明确数字人为 Phase 2
- 当前不为数字人重写主链路

---

## 10. 当前建议结论

当前最合理的推进顺序是：

1. 先把当前阅读优先工作台和导入链路做稳
2. 再把 3D 图谱与证据、节点详情、黑板形成更强联动
3. 再补 Runtime -> Teacher API Agent 的真实教学编排
4. 最后再谈数字人

这条顺序既符合你的要求，也最能保证项目不会在“酷炫但不稳定”的路径上翻车。
