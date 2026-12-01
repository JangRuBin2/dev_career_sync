import { DEFAULT_CATEGORIES, OTHER_CATEGORY } from "../notion/schema";
import type { Achievement, Project } from "../notion/types";

export interface ResumeProfile {
  name?: string;
  headline?: string;
  links?: { label: string; url: string }[];
}

const isConfirmed = (a: Achievement) =>
  (a.assignment === "확인됨" || a.assignment === "새 프로젝트") && a.exposure.includes("이력서");

/** 핵심 성과 섹션 설정 */
export interface HighlightOptions {
  /** 대분류 순서 (설정). 없으면 기본 목록 */
  categories?: readonly string[];
  /** 대분류마다 보여 줄 문장 수 (중요도 높은 순) */
  topN?: number;
}
export const DEFAULT_TOP_N = 4;

/** 중요도 높은 순 → 직접 정한 정렬 순 */
const byImportance = (a: Achievement, b: Achievement) =>
  (b.importance ?? 0) - (a.importance ?? 0) || (a.order ?? 999) - (b.order ?? 999);

/** 대분류 순서: 설정 목록 → 기타 → 목록에 없는 이름(설정에서 빠진 분류) */
function orderedCategories(achievements: Achievement[], categories: readonly string[]): string[] {
  const used = new Set(achievements.map((a) => a.category!));
  const listed = [...categories, OTHER_CATEGORY].filter((c) => used.has(c));
  const rest = [...used].filter((c) => !listed.includes(c)).sort();
  return [...listed, ...rest];
}

/** 대분류 한 개 섹션 (확인된 성과 중 상위 N개) */
export function renderCategorySection(category: string, achievements: Achievement[], topN = DEFAULT_TOP_N): string {
  const items = achievements.filter((a) => a.category === category && isConfirmed(a)).sort(byImportance).slice(0, topN);
  return [`### ${category}`, ...items.map((a) => `- ${a.text}`)].join("\n");
}

/** 핵심 성과 (대분류별 상위 N). 대분류가 없는 예전 성과는 프로젝트 섹션에 남는다 */
export function renderHighlights(achievements: Achievement[], opts: HighlightOptions = {}): string {
  const categories = opts.categories?.length ? opts.categories : DEFAULT_CATEGORIES;
  const confirmed = achievements.filter((a) => a.category && isConfirmed(a));
  if (!confirmed.length) return "";
  return orderedCategories(confirmed, categories)
    .map((c) => renderCategorySection(c, confirmed, opts.topN ?? DEFAULT_TOP_N))
    .join("\n\n");
}

function formatPeriod(p: Project["period"]): string {
  if (!p) return "";
  const fmt = (d: string) => d.slice(0, 7).replace("-", ".");
  return `${fmt(p.start)} ~ ${p.end ? fmt(p.end) : "진행중"}`;
}

function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => {
    const ao = a.resumeOrder ?? Number.MAX_SAFE_INTEGER;
    const bo = b.resumeOrder ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    return (b.period?.start ?? "").localeCompare(a.period?.start ?? "");
  });
}

function sortAchievements(list: Achievement[]): Achievement[] {
  return [...list].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

/** 프로젝트 한 개의 이력서 섹션 (Markdown) */
export function renderProjectSection(project: Project, achievements: Achievement[]): string {
  const lines: string[] = [];
  lines.push(`### ${project.name}`);
  const meta = [formatPeriod(project.period), project.role].filter(Boolean).join(" · ");
  if (meta) lines.push(`*${meta}*`);
  if (project.summary) lines.push("", project.summary);
  if (project.stack.length) lines.push("", `**기술스택** ${project.stack.join(", ")}`);
  const links = [project.publicUrl && `[서비스](${project.publicUrl})`, project.repoUrl && `[저장소](${project.repoUrl})`].filter(Boolean);
  if (links.length) lines.push("", links.join(" · "));
  // 대분류가 있는 성과는 핵심 성과 섹션에 모아 보여 주므로 여기서는 예전(대분류 없는) 성과만
  const items = sortAchievements(achievements.filter((a) => a.projectIds.includes(project.id) && isConfirmed(a) && !a.category));
  if (items.length) {
    lines.push("");
    for (const a of items) lines.push(`- ${a.text}`);
  }
  return lines.join("\n");
}

/** 이력서 전체 (Markdown) */
export function renderResume(
  input: { profile?: ResumeProfile; projects: Project[]; achievements: Achievement[]; generatedAt?: string } & HighlightOptions,
): string {
  const { profile = {}, achievements } = input;
  const projects = sortProjects(input.projects.filter((p) => p.onResume));
  const out: string[] = [];
  if (profile.name) out.push(`# ${profile.name}`);
  if (profile.headline) out.push(profile.headline);
  if (profile.links?.length) out.push(profile.links.map((l) => `[${l.label}](${l.url})`).join(" · "));
  out.push(`> CareerSync 자동 생성 · ${input.generatedAt ?? new Date().toISOString().slice(0, 10)}`);
  const highlights = renderHighlights(achievements, input);
  if (highlights) out.push("", "## 핵심 성과", "", highlights);
  out.push("", "## 경력 · 프로젝트");
  for (const p of projects) out.push("", renderProjectSection(p, achievements));
  return out.join("\n").trim() + "\n";
}

/**
 * 프로젝트 배정 확인 화면용 미리보기:
 * 성과 하나를 특정 프로젝트(또는 새 프로젝트)에 넣었을 때 해당 섹션의 Before / After.
 */
export function previewAssignment(input: {
  project: Project;
  achievements: Achievement[];
  candidate: Achievement;
  text?: string;
  topN?: number;
}): { before: string; after: string } {
  const assigned: Achievement = {
    ...input.candidate,
    text: input.text ?? input.candidate.text,
    projectIds: [input.project.id],
    assignment: "확인됨",
    exposure: input.candidate.exposure.length ? input.candidate.exposure : ["이력서"],
  };
  // 갱신안이면 예전 문장은 빠진다
  const others = input.achievements.filter((a) => a.id !== assigned.id && a.id !== input.candidate.replaces);
  const category = input.candidate.category;
  if (category) {
    // 대분류가 있는 성과는 핵심 성과의 해당 대분류 섹션이 바뀐다 (상위 N 밖이면 변화 없음)
    return {
      before: renderCategorySection(category, input.achievements, input.topN),
      after: renderCategorySection(category, [...others, assigned], input.topN),
    };
  }
  const before = renderProjectSection(input.project, input.achievements);
  const after = renderProjectSection(input.project, [...others, assigned]);
  return { before, after };
}

/** 줄 단위 간단 diff (미리보기 강조용) */
export function lineDiff(before: string, after: string): { type: "same" | "add" | "remove"; line: string }[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const setA = new Set(a);
  const setB = new Set(b);
  const out: { type: "same" | "add" | "remove"; line: string }[] = [];
  for (const line of a) if (!setB.has(line)) out.push({ type: "remove", line });
  for (const line of b) out.push({ type: setA.has(line) ? "same" : "add", line });
  return out;
}

export * from "./ai";
