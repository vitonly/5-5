import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp from "sharp";

const width = 794;
const height = 1123;

function imagePdf(images: Buffer[]) {
  const kids = images.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  const objects: (Buffer | string)[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${images.length} /Kids [${kids}] >>`,
  ];
  for (const image of images) {
    const first = objects.length + 1;
    const content = "q 595 0 0 842 0 0 cm /Im0 Do Q";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${first + 2} 0 R >> >> /Contents ${first + 1} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`),
        image, Buffer.from("\nendstream")]),
    );
  }
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let length = parts[0].length;
  for (const [i, object] of objects.entries()) {
    offsets.push(length);
    const bytes = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(object), Buffer.from("\nendobj\n")]);
    parts.push(bytes);
    length += bytes.length;
  }
  parts.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

export async function actPdf(fields: string[], version = 1) {
  const fontDir = join(process.cwd(), "src", "assets", "og-fonts");
  const fonts = await Promise.all(["latin", "cyrillic"].map(async subset => ({
    name: subset, data: await readFile(join(fontDir, `ibm-plex-sans-${subset}-400-normal.woff`)),
  })));
  const pages: string[][] = [[]];
  for (const field of fields) {
    const lines = field.replaceAll("≥", "не менее").replaceAll("≤", "не более").split(/\r?\n/)
      .flatMap(line => line.match(/.{1,57}(?:\s|$)|.{1,58}/gu) ?? [""]);
    if (lines.length <= 32 && pages.at(-1)!.length + lines.length > 32) pages.push([]);
    for (const line of lines) {
      if (pages.at(-1)!.length === 32) pages.push([]);
      pages.at(-1)!.push(line);
    }
  }
  const images = [];
  for (const [index, lines] of pages.entries()) {
    const response = new ImageResponse(
      <div style={{ display: "flex", flexDirection: "column", width, height, background: "#fff", color: "#172b2b", padding: 58,
        fontFamily: "cyrillic, latin", fontSize: 19 }}>
        <div style={{ display: "flex", fontSize: 31, marginBottom: 19 }}>Акт технического состояния</div>
        <div style={{ display: "flex", marginBottom: 24 }}>
          {version >= 2 ? "Приложение 8 · заполнено в тренировке" : "Учебная форма · модуль В"} · стр. {index + 1}
        </div>
        {lines.map((line, lineIndex) => <div key={lineIndex} style={{ display: "flex", minHeight: 27 }}>{line}</div>)}
      </div>, { width, height, fonts },
    );
    images.push(await sharp(Buffer.from(await response.arrayBuffer())).jpeg({ quality: 88 }).toBuffer());
  }
  return imagePdf(images);
}
