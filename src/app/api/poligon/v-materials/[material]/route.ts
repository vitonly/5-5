import { readFile } from "node:fs/promises";
import path from "node:path";
import { getPoligonUser } from "@/lib/poligon/server";
import { canReadVChecklists } from "@/lib/poligon/v-checklist-access";

export const runtime = "nodejs";

const materials = {
  task: { filename: "Task.md", type: "text/markdown; charset=utf-8" },
  "appendix-7": { filename: "Appendix-7-Blank.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  "appendix-8": { filename: "Appendix-8-Blank.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
};

export async function GET(_request: Request, { params }: { params: Promise<{ material: string }> }) {
  const user = await getPoligonUser();
  if (!user || !canReadVChecklists(user)) return new Response(null, { status: 404 });

  const { material } = await params;
  if (!Object.hasOwn(materials, material)) return new Response(null, { status: 404 });
  const { filename, type } = materials[material as keyof typeof materials];
  const file = await readFile(path.join(process.cwd(), "src/content/poligon/v-materials", filename));
  return new Response(new Uint8Array(file), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type": type,
    },
  });
}
