/**
 * AI 가 읽기 좋은 경력 데이터 (사람용 이력서와 같은 근거, 다른 모양).
 * 사람용은 대분류별 상위 N개 문장만, AI 용은 확인 전 후보까지 근거·지표·링크를 붙여 빠짐없이 담는다.
 * 모든 문자열은 금지어로 마스킹한다 (링크 주소 포함).
 */
import { formatImprovement } from "../metrics";
import { DEFAULT_CATEGORIES, OTHER_CATEGORY } from "../notion/schema";
import type { Achievement, Metric, Project, RecordEntry, WorkLog } from "../notion/types";
import { maskText, type DenyRule } from "../sanitize";
import type { ResumeProfile } from "./index";

/** AI 문서에 넣는 성과 상태 (반려 · 대체됨 · 보류는 뺀다) */
const INCLUDED = new Set(["확인됨", "새 프로젝트", "추천됨"]);
const EVIDENCE_LIMIT = 10;

export interface AiResumeInput {
  profile?: ResumeProfile;
  categories?: readonly string[];
  projects: Project[];
  achievements: Achievement[];
  records: RecordEntry[];
  metrics: Metric[];
  /** 근거 링크를 찾을 Work Log (GitHub 수집 행의 링크) */
  logs: WorkLog[];
  denylist?: DenyRule[];
  generatedAt?: string;
}

export interface AiAchievement {
  text: string;
  category: string | null;
  importance: number | null;
  /** confirmed: 본인이 확인함, candidate: 아직 확인 전 */
  status: "confirmed" | "candidate";
  project: string | null;
  period: { start: string; end: string | null } | null;
  tech: string[];
  metrics: { name: string; before: number | null; after: number | null; unit: string | null; improvement: string; method: string }[];
  evidence: string[];
}

export interface AiResume {
  generatedAt: string;
  profile: { name: string | null; headline: string | null };
  categories: string[];
  achievements: AiAchievement[];
  projects: { name: string; period: { start: string; end: string | null } | null; role: string; stack: string[]; summary: string }[];
}

/** 여러 기간을 가장 이른 시작 ~ 가장 늦은 끝으로 합친다 */
function mergePeriods(periods: (RecordEntry["period"])[]): AiAchievement["period"] {
  const list = periods.filter((p): p is NonNullable<typeof p> => !!p?.start);
  if (!list.length) return null;
  const start = list.map((p) => p.start).sort()[0]!;
  const ends = list.map((p) => p.end ?? p.start).sort();
  return { start, end: ends[ends.length - 1] ?? null };
}

export function buildAiResume(input: AiResumeInput): AiResume {
  const mask = (s: string) => maskText(s, input.denylist ?? []);
  const categories = [...(input.categories?.length ? input.categories : DEFAULT_CATEGORIES), OTHER_CATEGORY];
  const projectById = new Map(input.projects.map((p) => [p.id, p]));
  const recordById = new Map(input.records.map((r) => [r.id, r]));
  const logById = new Map(input.logs.map((l) => [l.id, l]));

  const achievements = input.achievements
    .filter((a) => a.assignment && INCLUDED.has(a.assignment))
    .map((a): AiAchievement => {
      const records = a.recordIds.map((id) => recordById.get(id)).filter((r): r is RecordEntry => !!r);
      const projectId = a.projectIds[0] ?? a.suggestedProjectId;
      const project = projectId ? projectById.get(projectId) : undefined;
      const metrics = input.metrics.filter((m) => m.recordIds.some((id) => a.recordIds.includes(id)));
      const links = records.flatMap((r) => r.logIds.map((id) => logById.get(id)?.link)).filter((l): l is string => !!l);
      return {
        text: mask(a.text),
        category: a.category,
        importance: a.importance,
        status: a.assignment === "추천됨" ? "candidate" : "confirmed",
        project: project ? mask(project.name) : a.suggestedProject ? mask(a.suggestedProject) : null,
        period: mergePeriods(records.map((r) => r.period)),
        tech: [...new Set(records.flatMap((r) => r.tech))],
        metrics: metrics.map((m) => ({
          name: mask(m.name),
          before: m.before,
          after: m.after,
          unit: m.unit,
          improvement: formatImprovement(m.improvement),
          method: mask(m.method),
        })),
        evidence: [...new Set(links)].slice(0, EVIDENCE_LIMIT).map(mask),
      };
    })
    .sort((x, y) => {
      const cx = x.category ? categories.indexOf(x.category) : categories.length + 1;
      const cy = y.category ? categories.indexOf(y.category) : categories.length + 1;
      return (cx < 0 ? categories.length : cx) - (cy < 0 ? categories.length : cy) || (y.importance ?? 0) - (x.importance ?? 0);
    });

  return {
    generatedAt: input.generatedAt ?? new Date().toISOString().slice(0, 10),
    profile: { name: input.profile?.name ? mask(input.profile.name) : null, headline: input.profile?.headline ? mask(input.profile.headline) : null },
    categories,
    achievements,
    projects: input.projects
      .filter((p) => p.onResume)
      .map((p) => ({ name: mask(p.name), period: p.period, role: mask(p.role), stack: p.stack, summary: mask(p.summary) })),
  };
}

const fmtPeriod = (p: AiAchievement["period"]) => (p ? `${p.start} ~ ${p.end ?? "진행중"}` : "");

/** 같은 내용을 Markdown 으로 (AI 에 링크 하나로 넘기기 좋게) */
export function renderAiResumeMarkdown(doc: AiResume): string {
  const out: string[] = [];
  out.push(`# ${doc.profile.name ?? "개발자"} · 경력 데이터 (AI 용)`);
  if (doc.profile.headline) out.push("", doc.profile.headline);
  out.push(
    "",
    `> 생성 ${doc.generatedAt} · 성과 ${doc.achievements.length}건`,
    "",
    "## 읽는 법",
    "- 이력서·자기소개서를 쓰는 AI 가 읽도록 만든 원자료다. 사람이 읽는 이력서는 이 중 중요도 높은 것만 골라 쓴다.",
    "- 중요도: 5 = 여러 시스템에 걸친 핵심 기능·숫자로 증명된 큰 개선, 3 = 한 기능 구현·원인 분석이 필요했던 수정, 2 = 작은 기능·단순 수정.",
    "- 상태: `확인됨` 은 본인이 확인한 문장, `확인 전` 은 자동 정리된 후보라 사실 확인이 필요하다.",
    "- 숫자는 지표(Before → After)에 있는 것만 사실이다. 지표가 없는 성과에 숫자를 만들어 넣지 말 것.",
    "- 회사·고객사 이름은 가려져 있다. 복원하려 하지 말 것.",
  );

  let current: string | null | undefined;
  for (const a of doc.achievements) {
    if (a.category !== current) {
      current = a.category;
      out.push("", `## ${a.category ?? "대분류 없음 (예전 성과)"}`);
    }
    const tags = [a.importance ? `중요도 ${a.importance}` : null, a.status === "confirmed" ? "확인됨" : "확인 전"].filter(Boolean).join(" · ");
    out.push("", `### ${a.text}`, `- ${tags}`);
    if (a.project) out.push(`- 프로젝트: ${a.project}`);
    if (a.period) out.push(`- 기간: ${fmtPeriod(a.period)}`);
    if (a.tech.length) out.push(`- 기술: ${a.tech.join(", ")}`);
    for (const m of a.metrics) {
      out.push(`- 지표: ${m.name} ${m.before ?? "?"} → ${m.after ?? "?"} ${m.unit ?? ""} (${m.improvement}) · 측정: ${m.method || "기록 없음"}`);
    }
    if (a.evidence.length) out.push(`- 근거: ${a.evidence.join(" , ")}`);
  }

  if (doc.projects.length) {
    out.push("", "## 프로젝트");
    for (const p of doc.projects) {
      const meta = [fmtPeriod(p.period), p.role, p.stack.join(", ")].filter(Boolean).join(" · ");
      out.push("", `### ${p.name}`, ...(meta ? [`- ${meta}`] : []), ...(p.summary ? [`- ${p.summary}`] : []));
    }
  }
  return out.join("\n") + "\n";
}
