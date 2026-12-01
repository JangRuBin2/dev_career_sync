import { NextResponse, type NextRequest } from "next/server";
import { unstable_cache } from "next/cache";
import { buildAiResume, parseDenylist, renderAiResumeMarkdown } from "@careersync/core";
import { CareerRepo } from "@careersync/core/notion";
import { isAdmin } from "@/lib/auth";
import { ALL_TAGS, userTag } from "@/lib/data";
import { getNotionConnection, getSettings, getUser, userIdByAiDocToken } from "@/lib/db/store";
import { notionForUser } from "@/lib/notion-oauth";

/**
 * AI 용 경력 문서 — 비밀 링크(토큰)를 아는 사람·AI 만 읽는다. 로그인 없이 열리므로 proxy 매처에서 뺐다.
 * GET /api/ai-resume/<token>            → Markdown
 * GET /api/ai-resume/<token>?format=json → JSON
 * 링크는 설정 화면에서 새로 만들거나 끌 수 있다.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const userId = await userIdByAiDocToken(token);
  const notFound = () => NextResponse.json({ error: "not found" }, { status: 404 });
  if (!userId) return notFound();

  const [user, conn, settings] = await Promise.all([getUser(userId), getNotionConnection(userId), getSettings(userId)]);
  if (!user || !isAdmin(user.githubId) || !conn?.dataSources) return notFound();
  const dataSources = conn.dataSources;

  // Notion 조회는 대시보드 캐시와 같은 사용자 태그로 묶어 5분 캐시 (성과를 확인하면 바로 무효화된다)
  const load = unstable_cache(
    async () => {
      const repo = new CareerRepo(notionForUser(userId, conn), dataSources);
      const [projects, achievements, records, metrics, logs] = await Promise.all([
        repo.listProjects(),
        repo.listAchievements(),
        repo.listRecords(),
        repo.listMetrics(),
        repo.listWorkLogs(),
      ]);
      return { projects, achievements, records, metrics, logs };
    },
    ["ai-resume", userId],
    { tags: ALL_TAGS.map((t) => userTag(userId, t)), revalidate: 300 },
  );

  const doc = buildAiResume({
    ...(await load()),
    profile: { name: settings.resumeName || undefined, headline: settings.resumeHeadline || undefined },
    categories: settings.achievementCategories,
    denylist: parseDenylist(settings.denylist),
  });

  const headers = {
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
  };
  if (request.nextUrl.searchParams.get("format") === "json") return NextResponse.json(doc, { headers });
  return new NextResponse(renderAiResumeMarkdown(doc), { headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8" } });
}
