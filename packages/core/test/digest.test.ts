import { describe, expect, it } from "vitest";
import { validateDigest, type Digest } from "../src/llm/digest";
import { achievement, log, project } from "./fixtures";

const base: Digest["records"][number] = {
  title: "결제 API 튜닝",
  summary: "인덱스 추가",
  highlights: ["a", "b", "c", "d"],
  role: "주도",
  tech: ["PostgreSQL"],
  logIds: ["l1", "ghost"],
  projectMatch: { projectId: "p1", newProjectName: null, confidence: 1.4, reason: "" },
  metrics: [
    { name: "p95", category: "성능", before: 820, after: 490, unit: "ms", direction: "낮을수록 좋음", method: "", confidence: "직접 측정", sourceQuote: "" },
    { name: "환각", category: "성능", before: 1000, after: 10, unit: "ms", direction: "낮을수록 좋음", method: "", confidence: "추정", sourceQuote: "" },
  ],
  achievements: [{ text: "x", category: "성능 개선", importance: 3, mergeInto: null }],
};

const ach = (over: Partial<Digest["records"][number]["achievements"][number]> = {}) => ({
  text: "캐시 도입으로 응답 개선",
  category: "성능 개선",
  importance: 3,
  mergeInto: null,
  ...over,
});

describe("validateDigest · 이력서 문장", () => {
  const run = (achievements: ReturnType<typeof ach>[], existing = [achievement({ id: "a-old", category: "성능 개선" })]) =>
    validateDigest({ records: [{ ...base, achievements }], blogIdeas: [], securityNotes: [] }, [log()], [project()], { existing }).records[0]!
      .achievements;

  it("중요도 1 (잡무) 은 버리고, 범위를 벗어난 중요도는 1~5 로 맞춘다", () => {
    const out = run([ach({ text: "문구 수정", importance: 1 }), ach({ importance: 9 }), ach({ importance: 2.4 })]);
    expect(out.map((a) => a.importance)).toEqual([5, 2]);
  });

  it("목록에 없는 대분류는 기타", () => {
    expect(run([ach({ category: "아무거나" })])[0]?.category).toBe("기타");
  });

  it("없는 성과로의 병합은 새 후보로, 같은 성과에 두 번 병합하면 두 번째는 새 후보로", () => {
    const out = run([ach({ mergeInto: "ghost" }), ach({ mergeInto: "a-old" }), ach({ mergeInto: "a-old" })]);
    expect(out.map((a) => a.mergeInto)).toEqual([null, "a-old", null]);
  });

  it("한 번 정리에 문장은 8개까지, 중요도 낮은 것부터 뺀다", () => {
    const many = Array.from({ length: 10 }, (_, i) => ach({ text: `t${i}`, importance: i < 2 ? 2 : 4 }));
    const out = run(many);
    expect(out).toHaveLength(8);
    expect(out.every((a) => a.importance === 4)).toBe(true);
  });
});

describe("validateDigest", () => {
  it("없는 logId 제거, 원문에 없는 숫자 지표 제거, 신뢰도 클램프, 핵심성과 3개 제한", () => {
    const out = validateDigest({ records: [base], blogIdeas: [], securityNotes: [] }, [log()], [project()]);
    const rec = out.records[0]!;
    expect(rec.logIds).toEqual(["l1"]);
    expect(rec.metrics.map((m) => m.name)).toEqual(["p95"]);
    expect(rec.projectMatch.confidence).toBe(1);
    expect(rec.highlights).toHaveLength(3);
  });
  it("없는 프로젝트 ID 는 새 프로젝트 제안으로 바뀐다", () => {
    const rec = { ...base, projectMatch: { projectId: "nope", newProjectName: null, confidence: 0.5, reason: "" } };
    const out = validateDigest({ records: [rec], blogIdeas: [], securityNotes: [] }, [log()], [project()]);
    expect(out.records[0]?.projectMatch).toMatchObject({ projectId: null, newProjectName: "결제 API 튜닝" });
  });
  it("근거 로그가 하나도 없는 record 는 버린다", () => {
    const rec = { ...base, logIds: ["ghost"] };
    expect(validateDigest({ records: [rec], blogIdeas: [], securityNotes: [] }, [log()], [project()]).records).toHaveLength(0);
  });
});
