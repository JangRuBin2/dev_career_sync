import { describe, expect, it } from "vitest";
import { lineDiff, previewAssignment, renderResume } from "../src/resume";
import { achievement, project } from "./fixtures";

describe("renderResume", () => {
  it("확정된 성과만, 이력서 노출 프로젝트만 렌더한다", () => {
    const md = renderResume({
      profile: { name: "홍길동" },
      projects: [project(), project({ id: "p2", name: "숨김 프로젝트", onResume: false })],
      achievements: [achievement(), achievement({ id: "a2", text: "추천만 된 성과", assignment: "추천됨" })],
      generatedAt: "2026-11-04",
    });
    expect(md).toContain("### 결제 시스템 고도화");
    expect(md).toContain("- 쿼리 튜닝으로 결제 API p95 응답시간 40% 단축");
    expect(md).toContain("2026.03 ~ 진행중");
    expect(md).not.toContain("숨김 프로젝트");
    expect(md).not.toContain("추천만 된 성과");
  });
});

describe("핵심 성과 (대분류별 상위 N)", () => {
  const cat = (id: string, importance: number, category = "성능 개선", over = {}) =>
    achievement({ id, text: `${category} ${id}`, category, importance, ...over });

  it("대분류 순서대로, 중요도 높은 순으로 상위 N개만, 확인 전·대체됨은 빼고 그린다", () => {
    const md = renderResume({
      projects: [project()],
      achievements: [
        cat("s1", 2, "검색"),
        cat("p1", 3),
        cat("p2", 5),
        cat("p3", 4),
        cat("p4", 5, "성능 개선", { assignment: "추천됨" }),
        cat("p5", 5, "성능 개선", { assignment: "대체됨" }),
        cat("x1", 3, "직접 만든 분류"),
      ],
      categories: ["성능 개선", "검색"],
      topN: 2,
    });
    expect(md).toContain("## 핵심 성과");
    const section = md.slice(md.indexOf("## 핵심 성과"), md.indexOf("## 경력"));
    expect(section.match(/^### .+$/gm)).toEqual(["### 성능 개선", "### 검색", "### 직접 만든 분류"]);
    expect(section).toContain("- 성능 개선 p2\n- 성능 개선 p3\n");
    expect(section).not.toMatch(/p1|p4|p5/);
  });

  it("대분류가 있는 성과는 프로젝트 섹션에 중복으로 나오지 않는다 (예전 성과는 그대로)", () => {
    const md = renderResume({ projects: [project()], achievements: [achievement(), cat("n1", 4)] });
    const projectPart = md.slice(md.indexOf("## 경력"));
    expect(projectPart).toContain("- 쿼리 튜닝으로 결제 API p95 응답시간 40% 단축");
    expect(projectPart).not.toContain("성능 개선 n1");
  });

  it("대분류가 없으면 핵심 성과 섹션이 없다", () => {
    expect(renderResume({ projects: [project()], achievements: [achievement()] })).not.toContain("## 핵심 성과");
  });

  it("갱신안 미리보기는 대분류 섹션에서 예전 문장을 빼고 새 문장을 넣는다", () => {
    const old = cat("old", 4);
    const candidate = cat("new", 4, "성능 개선", { assignment: "추천됨", replaces: "old", text: "갱신된 문장" });
    const { before, after } = previewAssignment({ project: project(), achievements: [old], candidate });
    expect(before).toContain("- 성능 개선 old");
    expect(after).toContain("- 갱신된 문장");
    expect(after).not.toContain("성능 개선 old");
  });
});

describe("previewAssignment", () => {
  it("후보 성과를 넣었을 때 섹션 Before/After 를 만든다", () => {
    const candidate = achievement({ id: "a9", text: "캐시 도입으로 DB 부하 30% 감소", projectIds: [], assignment: "추천됨" });
    const { before, after } = previewAssignment({ project: project(), achievements: [achievement()], candidate });
    expect(before).not.toContain("캐시 도입");
    expect(after).toContain("- 캐시 도입으로 DB 부하 30% 감소");
    const diff = lineDiff(before, after);
    expect(diff.filter((d) => d.type === "add").map((d) => d.line)).toEqual(["- 캐시 도입으로 DB 부하 30% 감소"]);
  });
});
