# 知识图谱数据模型与 Schema（草案 v0.1）

## 1. 文档目标

本文件用于把现有架构设计、前端可视化设计、接口设计进一步收束为一套**统一的知识图谱数据模型**。

它解决的是下面这几个核心问题：

1. 哪些实体应该是图谱节点
2. 哪些实体应该只是检索证据而不是图谱节点
3. 前端图谱渲染、Teacher API 返回、后端图存储三者之间如何保持口径一致
4. 后续 `knowledge-worker`、`teacher-api`、`web-app` 应该围绕什么 schema 开发

这份文档将作为：

- 图谱建模基线
- 图谱接口契约基线
- 前端图谱渲染类型基线
- 检索证据与图谱边界基线

### 当前实现说明

当前代码没有接入 Neo4j 或外部向量数据库，实际运行时存储为 JSON 文件：

- course bundle：`apps/teacher-api/app/data/runtime/courses/{courseId}.json`
- chunks sidecar：`apps/teacher-api/app/data/runtime/chunks/{courseId}.json`
- embeddings sidecar：`apps/teacher-api/app/data/runtime/embeddings/{courseId}.json`
- active course：`apps/teacher-api/app/data/runtime/active-course.json`

`teacher-api` 会优先读取这些运行时文件；不存在时回退到内置 mock fixtures。`knowledge-worker` 目前只是 demo pipeline，真实教材导入与图谱/证据/向量记录生成暂时在 `teacher-api` 的 ingestion service 内完成。

---

## 2. 设计原则

## 2.1 图谱服务于教学，不是为了“图而图”

本项目中的知识图谱不是纯学术图数据库展示，而是面向课堂助教工作台的**教学知识网络**。

因此图谱中的实体应该优先表达：

- 课程结构
- 知识依赖
- 教学示例
- 练习关联
- 常见误区
- 教学目标

而不是为了图看起来复杂，把所有原始文本块都塞成节点。

## 2.2 图谱节点与证据记录分离

这是本项目最重要的建模边界之一。

### 应作为图谱节点的内容

适合作为图谱节点的是：

- 课程
- 章节
- 知识点
- 教学示例
- 练习
- 常见误区
- 教学目标

这些对象具有较稳定的语义身份，且适合用关系边表达其教学联系。

### 不应默认作为图谱节点的内容

以下内容默认不作为图谱节点，而作为**证据记录（Evidence Record）**：

- 教材片段
- 课件切片
- 教案摘录
- 讲义段落
- 习题原文全文切片
- 案例原文全文切片

这些内容更适合作为检索返回的证据卡片，而不是让图谱画布变成“文本块拼接墙”。

### 特别说明：示例 / 习题的双层结构

`example` 与 `exercise` 在本项目中可以同时有两层含义：

1. **图谱层节点**：表示一个教学示例或练习任务作为教学对象本身
2. **证据层记录**：表示该示例/习题的原文片段、题面、解析、出处等内容

也就是说：

- 图上可以有 `example-*`、`exercise-*` 节点
- 右侧证据面板展示的则是它们关联的 `ev-*` 证据记录

这样既保留教学结构，又不会让图谱本身过载。

---

## 3. 模型分层

建议把知识图谱相关数据分成 3 层来看：

## 3.1 存储层模型（Storage Model）

面向：

- 图数据库 / 图存储层
- `knowledge-worker`
- 图谱构建任务

特点：

- 更关注节点标签、关系类型、索引字段
- 可包含额外构建字段
- 不直接等于前端渲染结构

## 3.2 传输层模型（Transport Model）

面向：

- `teacher-api`
- 前后端接口
- Copilot Runtime 与前端 UI

特点：

- 字段口径稳定
- 适合作为 API 返回契约
- 不泄露底层数据库细节

## 3.3 视图层模型（View Model）

面向：

- `web-app`
- `react-force-graph-3d` / Three.js 渲染
- 右侧详情抽屉与联动 UI

特点：

- 包含渲染需要的派生字段
- 可以补充视觉 style key
- 不应反向污染存储层 schema

---

## 4. 节点类型定义

## 4.1 节点类型枚举

建议首版固定如下节点类型：

```ts
export type KnowledgeGraphNodeType =
  | "course"
  | "chapter"
  | "knowledge"
  | "example"
  | "exercise"
  | "misconception"
  | "objective";
```

说明：

- `course`：课程根节点，可作为逻辑根，不一定总在画布显示
- `chapter`：章节节点
- `knowledge`：知识点节点，是图谱主干核心
- `example`：教学示例节点
- `exercise`：练习节点
- `misconception`：常见误区节点
- `objective`：教学目标节点

---

## 4.2 节点基础字段

所有图谱节点建议共享以下基础字段：

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `string` | 是 | 全局稳定 ID |
| `type` | `KnowledgeGraphNodeType` | 是 | 节点类型 |
| `label` | `string` | 是 | 节点显示名称 |
| `summary` | `string` | 是 | 节点简述，用于 hover / detail |
| `courseId` | `string` | 是 | 所属课程 ID |
| `chapterId` | `string?` | 否 | 所属章节 ID；`course` 节点可为空 |
| `tags` | `string[]` | 否 | 标签 |
| `keywords` | `string[]` | 否 | 检索关键词 |
| `importance` | `1 \| 2 \| 3 \| 4 \| 5` | 否 | 重要程度 |
| `difficulty` | `1 \| 2 \| 3 \| 4 \| 5` | 否 | 理解难度 |
| `evidenceIds` | `string[]` | 否 | 关联证据 ID 列表 |
| `metadata` | `Record<string, unknown>` | 否 | 扩展元数据 |

建议的传输层接口：

```ts
export interface KnowledgeGraphNode {
  id: string;
  type: KnowledgeGraphNodeType;
  label: string;
  summary: string;
  courseId: string;
  chapterId?: string;
  tags?: string[];
  keywords?: string[];
  importance?: 1 | 2 | 3 | 4 | 5;
  difficulty?: 1 | 2 | 3 | 4 | 5;
  evidenceIds?: string[];
  metadata?: Record<string, unknown>;
}
```

---

## 4.3 各节点类型扩展字段

### `course`

建议扩展字段：

- `name`
- `description`
- `chapterCount`
- `recommendedEntryNodeIds`

### `chapter`

建议扩展字段：

- `order`
- `chapterTitle`
- `overview`
- `parentChapterId`（如果未来支持章节树）

### `knowledge`

建议扩展字段：

- `aliases`
- `coreQuestion`
- `commonConfusions`
- `learningTips`

### `example`

建议扩展字段：

- `scenario`
- `takeaway`
- `sourceType`

### `exercise`

建议扩展字段：

- `exerciseType`
- `promptSummary`
- `answerHint`
- `assessmentFocus`

### `misconception`

建议扩展字段：

- `wrongBelief`
- `correction`
- `whyItHappens`

### `objective`

建议扩展字段：

- `targetOutcome`
- `assessmentHint`
- `priority`

---

## 5. 关系类型定义

## 5.1 关系类型枚举

建议首版固定如下边类型：

```ts
export type KnowledgeGraphEdgeType =
  | "contains"
  | "prerequisite"
  | "related_knowledge"
  | "related_example"
  | "related_exercise"
  | "common_misconception"
  | "supports_objective";
```

---

## 5.2 边基础字段

| 字段 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | `string` | 是 | 边 ID |
| `type` | `KnowledgeGraphEdgeType` | 是 | 关系类型 |
| `source` | `string` | 是 | 起点节点 ID |
| `target` | `string` | 是 | 终点节点 ID |
| `label` | `string` | 否 | 用于 UI 显示的关系文本 |
| `weight` | `number` | 否 | 关系强度或排序权重 |
| `bidirectional` | `boolean` | 否 | 是否双向语义 |
| `metadata` | `Record<string, unknown>` | 否 | 扩展信息 |

建议的传输层接口：

```ts
export interface KnowledgeGraphEdge {
  id: string;
  type: KnowledgeGraphEdgeType;
  source: string;
  target: string;
  label?: string;
  weight?: number;
  bidirectional?: boolean;
  metadata?: Record<string, unknown>;
}
```

---

## 5.3 各关系类型语义说明

| 关系类型 | 允许方向 | 说明 |
|----------|----------|------|
| `contains` | `course -> chapter`、`chapter -> knowledge/example/exercise/objective` | 结构性包含关系 |
| `prerequisite` | `knowledge -> knowledge` | 前置依赖关系 |
| `related_knowledge` | `knowledge -> knowledge` | 非严格前置的关联知识 |
| `related_example` | `knowledge/objective -> example` | 关联教学示例 |
| `related_exercise` | `knowledge/objective -> exercise` | 关联练习 |
| `common_misconception` | `knowledge -> misconception` | 常见误区 |
| `supports_objective` | `knowledge/example/exercise -> objective` | 服务于某教学目标 |

---

## 6. 证据记录模型

证据记录不属于默认图谱节点集合，但它与图谱强关联。

## 6.1 证据类型枚举

```ts
export type EvidenceType =
  | "textbook"
  | "slides"
  | "lesson_note"
  | "case_material"
  | "exercise_material"
  | "qa_note";
```

## 6.2 证据记录接口

```ts
export interface EvidenceRecord {
  id: string;
  type: EvidenceType;
  title: string;
  snippet: string;
  content?: string | null;
  source: string;
  courseId: string;
  chapterId?: string;
  relatedNodeIds: string[];
  pageRef?: string;
  score?: number;
  metadata?: Record<string, unknown>;
}
```

说明：

- `relatedNodeIds` 是证据与图谱联动的关键字段
- 证据卡片由检索返回，但可以反向定位到图节点
- 一个节点可以挂多个证据
- 一个证据也可以同时关联多个知识点
- 当前实现中 `content` 用于承载完整教材片段，`snippet` 用于卡片摘要
- 当前实现中 `metadata` 会保存 `nodeType`、`readerRoles`、`chunkOrder`、`sourceFilename`、`anchorNodeId`、`parserMode` 等 reader/RAG 辅助字段

---

## 7. 前端渲染层字段建议

前端渲染时，可以在不污染传输层契约的前提下，为节点追加视图字段：

```ts
export interface KnowledgeGraphNodeViewModel extends KnowledgeGraphNode {
  render: {
    styleKey: string;
    icon?: string;
    colorToken?: string;
    defaultSize?: "sm" | "md" | "lg";
  };
}
```

这里的 `render` 字段建议：

- 在前端 view model 中生成
- 不作为图数据库持久化字段
- 不直接作为 Teacher API 原始返回必填字段

也就是说：

- 存储层负责“是什么”
- 前端 view model 负责“怎么画”

---

## 8. API 传输层 Schema 建议

## 8.1 图谱概览接口

对应：`GET /api/v1/courses/{courseId}/graph/overview`

```ts
export interface KnowledgeGraphOverview {
  courseId: string;
  nodeCount: number;
  edgeCount: number;
  chapterRoots: string[];
  recommendedEntryNodes: string[];
}
```

说明：

- 该接口只返回首屏摘要信息
- 不返回完整图数据

## 8.2 子图接口

对应：`GET /api/v1/courses/{courseId}/graph/subgraph`

```ts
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
```

说明：

- `partial=true` 表示这是局部子图，不代表课程全图
- `rootNodeIds` 表示当前聚焦中心

## 8.3 节点详情接口

对应：`GET /api/v1/graph/nodes/{nodeId}`

```ts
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
```

说明：

- 节点详情不等于子图
- 详情接口偏“语义补充”，子图接口偏“结构展示”

---

## 9. 图数据库存储映射建议

当前代码暂未使用图数据库，图数据存储在 course bundle JSON 的 `subgraph`、`graphOverview`、`nodeDetails` 字段中。

如果后续底层采用 Neo4j 或类似图层，可考虑如下映射：

### 节点标签建议

- `Course`
- `Chapter`
- `KnowledgePoint`
- `Example`
- `Exercise`
- `Misconception`
- `LearningObjective`

### 关系标签建议

- `CONTAINS`
- `PREREQUISITE`
- `RELATED_KNOWLEDGE`
- `RELATED_EXAMPLE`
- `RELATED_EXERCISE`
- `COMMON_MISCONCEPTION`
- `SUPPORTS_OBJECTIVE`

### 注意事项

- API 层不应直接暴露图数据库标签命名
- 存储标签与传输层枚举可以不同，但必须有稳定映射
- 建议由 repository / adapter 层统一完成映射

---

## 10. 向量检索与图谱的关系

本项目不是“只有图谱”，而是**图谱检索 + 语义检索混合**。

因此建议：

### 图谱负责

- 表达知识结构
- 表达前置依赖
- 表达教学对象之间的关系
- 为前端提供可视化与路径引导

### 向量检索负责

- 返回具体教材片段
- 返回课件摘录
- 返回习题原文、案例段落等证据
- 为回答生成提供文本依据

当前实现：

- 上传教材后，embedding 结果写入 embeddings sidecar JSON
- `evidence_service.search_evidence()` 会优先加载 bundle + vectorRecords
- 有查询文本且 embedding 可用时，使用 cosine similarity 排序
- embedding 不可用时，回退到标题和 snippet 的词面加权

### 联动方式

- 节点通过 `evidenceIds` 或 `relatedNodeIds` 关联证据
- Teacher API 返回回答时，同时返回关联节点与证据 ID
- 前端通过图谱与证据面板联动，完成“说什么 / 为什么 / 对应哪块知识”的统一呈现

---

## 11. 校验规则建议

为了保证图谱可用性，建议在 `teacher-api` ingestion pipeline、`knowledge-worker` 或数据校验脚本中加入以下规则：

## 11.1 ID 规则

- 所有节点 ID 必须全局唯一
- 所有边 ID 必须全局唯一
- ID 必须带类型前缀

## 11.2 归属规则

- 除 `course` 外，所有节点都必须归属某个 `courseId`
- 除 `course`、必要时的 `chapter` 外，其余节点应尽量具备 `chapterId`

## 11.3 关系规则

- `prerequisite` 只能发生在 `knowledge -> knowledge`
- `common_misconception` 的 target 必须是 `misconception`
- `related_example` 的 target 必须是 `example`
- `related_exercise` 的 target 必须是 `exercise`

## 11.4 证据规则

- 证据记录必须至少关联一个图节点
- 不允许返回完全无法定位的证据卡片

## 11.5 子图规则

- 子图接口必须允许返回局部图
- 子图中节点数量应受控，避免首版画布过载

---

## 12. 最小示例

下面是一个最小可演示子图示例：

```json
{
  "courseId": "software-requirements-analysis",
  "rootNodeIds": ["knowledge-001"],
  "nodes": [
    {
      "id": "chapter-01",
      "type": "chapter",
      "label": "需求边界",
      "summary": "明确系统边界与外部环境",
      "courseId": "software-requirements-analysis"
    },
    {
      "id": "knowledge-001",
      "type": "knowledge",
      "label": "系统边界",
      "summary": "定义系统负责什么，不负责什么",
      "courseId": "software-requirements-analysis",
      "chapterId": "chapter-01",
      "evidenceIds": ["ev-001", "ev-002"]
    },
    {
      "id": "misconception-001",
      "type": "misconception",
      "label": "把所有业务都算进系统内部",
      "summary": "常见错误是把外部角色职责也并入系统范围",
      "courseId": "software-requirements-analysis",
      "chapterId": "chapter-01"
    },
    {
      "id": "example-001",
      "type": "example",
      "label": "在线选课系统边界示例",
      "summary": "用在线选课系统说明系统边界划分",
      "courseId": "software-requirements-analysis",
      "chapterId": "chapter-01"
    }
  ],
  "edges": [
    {
      "id": "edge-001",
      "type": "contains",
      "source": "chapter-01",
      "target": "knowledge-001",
      "label": "包含"
    },
    {
      "id": "edge-002",
      "type": "common_misconception",
      "source": "knowledge-001",
      "target": "misconception-001",
      "label": "常见误区"
    },
    {
      "id": "edge-003",
      "type": "related_example",
      "source": "knowledge-001",
      "target": "example-001",
      "label": "关联示例"
    }
  ],
  "meta": {
    "partial": true,
    "depth": 1,
    "generatedAt": "2026-04-22T10:00:00Z"
  }
}
```

---

## 13. 与现有文档的对应关系

本文件与其他设计文档的关系如下：

- `docs/01-总体架构设计.md`
  - 定义了图谱是前端核心交互对象
- `docs/03-前端体验与知识图谱可视化设计.md`
  - 定义了图谱节点类型与交互目标
- `docs/05-前端页面与组件清单.md`
  - 定义了图谱组件拆分与状态归属
- `docs/06-接口设计文档.md`
  - 定义了图谱相关 API 边界

而本文件负责把这些分散描述**收束为统一 schema**。

---

## 14. 当前建议结论

当前最合理的建模方案是：

1. 用 `course / chapter / knowledge / example / exercise / misconception / objective` 作为图谱节点主集合
2. 用 `contains / prerequisite / related_* / common_misconception / supports_objective` 作为核心关系集合
3. 把教材片段、课件摘录、题面切片等保留为 `EvidenceRecord`，而不是默认画成节点
4. 前端通过 view model 追加渲染字段，但不反向污染后端存储 schema
5. Teacher API 统一围绕 `overview / subgraph / node detail / evidence` 四类响应组织图谱能力
6. 当前运行时数据用 JSON bundle + sidecar 文件承载，后续迁移到图数据库时需保持传输层 schema 不变

这样可以同时满足：

- 前端可视化可读性
- 后端结构稳定性
- 检索联动能力
- 后续扩展空间

也能最大程度避免把知识图谱做成“看起来很复杂，其实难以维护”的那种翻车现场。
