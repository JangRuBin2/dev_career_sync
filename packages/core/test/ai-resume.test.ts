import { describe, expect, it } from "vitest";
import { buildAiResume, renderAiResumeMarkdown } from "../src/resume";
import type { Metric, RecordEntry } from "../src/notion/types";
import { achievement, log, project } from "./fixtures";

const record = (over: Partial<RecordEntry> = {}): RecordEntry => ({
  id: "r1",
  url: "",
  title: "2026-W43 결제 API 튜닝",
  period: { start: "2026-10-19", end: "2026-10-23" },
  cadence: "주간",
  summary: "",
  highlights: "",
  role: "",
  contribution: null,
  tech: ["MySQL", "Spring"],
  projectIds: ["p1"],
  logIds: ["l1", "l2"],
  metricIds: [],
  attachmentIds: [],
  status: "초안",
  confirmedAt: null,
  origin: "자동",
  ...over,
});

const metric: Metric = {
  id: "m1",
  name: "p95",
  category: "성능",
  before: 820,
  after: 490,
  unit: "ms",
  direction: "낮을수록 좋음",
  improvement: 40.2,
  method: "APM 대시보드",
  period: null,
  confidence: "직접 측정",
  evidence: "",
  recordIds: ["r1"],
  status: "초안",
};

describe("AI 용 경력 문서", () => {
  const doc = buildAiResume({
    profile: { name: "홍길동" },
    categories: ["성능 개선"],
    projects: [project()],
    achievements: [
      achievement({ id: "a1", text: "ACME 결제 API 튜닝", category: "성능 개선", importance: 4 }),
      achievement({ id: "a2", text: "후보 문장", category: "성능 개선", importance: 5, assignment: "추천됨", projectIds: [] }),
      achievement({ id: "a3", text: "반려된 문장", assignment: "반려" }),
      achievement({ id: "a4", text: "밀려난 문장", assignment: "대체됨" }),
    ],
    records: [record()],
    metrics: [metric],
    logs: [log({ link: "https://github.com/acme/api/pull/1" }), log({ id: "l2", link: null })],
    denylist: [{ from: "ACME", to: "A사" }],
    generatedAt: "2026-12-01",
  });

  it("반려·대체됨은 빼고, 확인 전 후보는 상태를 달아 넣는다", () => {
    expect(doc.achievements.map((a) => [a.text, a.status])).toEqual([
      ["후보 문장", "candidate"],
      ["A사 결제 API 튜닝", "confirmed"],
    ]);
  });

  it("근거 기록의 기간·기술·지표·링크를 붙이고 금지어를 가린다 (링크 포함)", () => {
    const a = doc.achievements.find((x) => x.status === "confirmed")!;
    expect(a.period).toEqual({ start: "2026-10-19", end: "2026-10-23" });
    expect(a.tech).toEqual(["MySQL", "Spring"]);
    expect(a.metrics[0]).toMatchObject({ before: 820, after: 490, improvement: "+40.2%" });
    expect(a.evidence).toEqual(["https://github.com/A사/api/pull/1"]);
    expect(a.project).toBe("결제 시스템 고도화");
  });

  it("Markdown 은 대분류 제목 아래 성과별 근거를 쓴다", () => {
    const md = renderAiResumeMarkdown(doc);
    expect(md).toContain("## 성능 개선");
    expect(md).toContain("### A사 결제 API 튜닝\n- 중요도 4 · 확인됨");
    expect(md).toContain("- 지표: p95 820 → 490 ms (+40.2%) · 측정: APM 대시보드");
    expect(md).not.toContain("ACME");
  });
});
