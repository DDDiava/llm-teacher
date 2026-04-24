from app.schemas.courses import CourseChapter, CourseContext, CourseDetail, CourseSummary
from app.schemas.evidence import EvidenceRecord
from app.schemas.graph import (
    KnowledgeGraphEdge,
    KnowledgeGraphNode,
    KnowledgeGraphOverview,
    KnowledgeNodeDetailResponse,
    KnowledgeSubgraphMeta,
    KnowledgeSubgraphResponse,
)
from app.schemas.teaching import TeachingState

COURSE = CourseDetail(
    id="software-requirements-analysis",
    name="软件需求分析",
    description="面向软件需求分析课程的前端优先课堂助教工作台。",
    chapter_count=12,
    knowledge_node_count=186,
    recommended_entry_node_ids=["knowledge-001", "knowledge-002"],
)

COURSE_SUMMARY = CourseSummary(**COURSE.model_dump(exclude={"recommended_entry_node_ids"}))

CHAPTERS = [
    CourseChapter(id="chapter-01", title="需求边界", order=1),
    CourseChapter(id="chapter-02", title="用户角色与场景", order=2),
]

COURSE_CONTEXT = CourseContext(
    course_id=COURSE.id,
    current_chapter_id="chapter-01",
    current_knowledge_node_id="knowledge-001",
    recommended_entry_nodes=COURSE.recommended_entry_node_ids,
)

SUBGRAPH = KnowledgeSubgraphResponse(
    course_id=COURSE.id,
    root_node_ids=["knowledge-001"],
    nodes=[
        KnowledgeGraphNode(
            id="chapter-01",
            type="chapter",
            label="需求边界",
            summary="明确系统边界与外部环境。",
            course_id=COURSE.id,
        ),
        KnowledgeGraphNode(
            id="knowledge-001",
            type="knowledge",
            label="系统边界",
            summary="定义系统负责什么，不负责什么。",
            course_id=COURSE.id,
            chapter_id="chapter-01",
            evidence_ids=["ev-001", "ev-002"],
        ),
        KnowledgeGraphNode(
            id="misconception-001",
            type="misconception",
            label="把所有业务都算进系统内部",
            summary="常见错误是把外部角色职责也并入系统范围。",
            course_id=COURSE.id,
            chapter_id="chapter-01",
        ),
        KnowledgeGraphNode(
            id="example-001",
            type="example",
            label="在线选课系统边界示例",
            summary="用在线选课系统说明系统边界划分。",
            course_id=COURSE.id,
            chapter_id="chapter-01",
        ),
    ],
    edges=[
        KnowledgeGraphEdge(
            id="edge-001",
            type="contains",
            source="chapter-01",
            target="knowledge-001",
            label="包含",
        ),
        KnowledgeGraphEdge(
            id="edge-002",
            type="common_misconception",
            source="knowledge-001",
            target="misconception-001",
            label="常见误区",
        ),
        KnowledgeGraphEdge(
            id="edge-003",
            type="related_example",
            source="knowledge-001",
            target="example-001",
            label="关联示例",
        ),
    ],
    meta=KnowledgeSubgraphMeta(
        partial=True,
        depth=1,
        generated_at="2026-04-22T10:00:00Z",
        relation_types=["contains", "common_misconception", "related_example"],
        node_types=["chapter", "knowledge", "misconception", "example"],
    ),
)

GRAPH_OVERVIEW = KnowledgeGraphOverview(
    course_id=COURSE.id,
    node_count=186,
    edge_count=312,
    chapter_roots=["chapter-01", "chapter-02"],
    recommended_entry_nodes=COURSE.recommended_entry_node_ids,
)

NODE_DETAIL = KnowledgeNodeDetailResponse(
    node=SUBGRAPH.nodes[1],
    prerequisites=[],
    downstream_node_ids=[],
    related_example_ids=["example-001"],
    related_exercise_ids=[],
    misconception_ids=["misconception-001"],
    objective_ids=[],
    recommended_evidence_ids=["ev-001", "ev-002"],
    common_questions=["需求边界和系统边界有什么区别？"],
)

EVIDENCE_ITEMS = [
    EvidenceRecord(
        id="ev-001",
        type="textbook",
        title="教材：系统边界定义",
        snippet="系统边界用于界定系统职责与外部环境，避免把外部参与者职责错误地并入系统内部。",
        content="系统边界用于界定系统职责与外部环境，避免把外部参与者职责错误地并入系统内部。\n\n在需求分析阶段，边界并不是一个装饰性的框，而是后续范围控制、角色识别和接口设计的前提。",
        source="教材第 12 页",
        course_id=COURSE.id,
        chapter_id="chapter-01",
        related_node_ids=["knowledge-001"],
        metadata={"nodeType": "knowledge", "chunkOrder": 1},
    ),
    EvidenceRecord(
        id="ev-002",
        type="lesson_note",
        title="讲义：边界分析案例",
        snippet="通过在线选课系统案例，可以清楚区分学生、教务系统与支付平台之间的职责边界。",
        content="通过在线选课系统案例，可以清楚区分学生、教务系统与支付平台之间的职责边界。\n\n讲授时可以先让学生画边界，再用支付平台是否在系统内部这个问题检查其理解是否稳定。",
        source="讲义第 3 节",
        course_id=COURSE.id,
        chapter_id="chapter-01",
        related_node_ids=["knowledge-001", "example-001"],
        metadata={"nodeType": "example", "chunkOrder": 2},
    ),
]

TEACHING_STATE = TeachingState(
    course_id=COURSE.id,
    chapter_id="chapter-01",
    current_node_id="knowledge-001",
    mode="explain",
    recent_questions=["需求边界和系统边界有什么区别？"],
    suggested_questions=[
        "为什么系统边界总是容易画错？",
        "能不能给我一个在线选课系统的边界例子？",
        "这个知识点会关联到哪些常见误区？",
    ],
    blackboard_summary=[
        "系统边界用于界定系统内部职责与外部环境。",
        "边界划分错误会导致需求范围膨胀。",
    ],
)
