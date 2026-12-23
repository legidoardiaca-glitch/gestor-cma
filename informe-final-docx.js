import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  LineRuleType,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { toPng } from "html-to-image";
import { INFORME_COLORS, fmtValue, resolveTableRows } from "./informe-final.jsx";

const FONT = "Verdana";
const PINK = INFORME_COLORS.pink.slice(1);
const BROWN = INFORME_COLORS.brown.slice(1);
const LIGHT_PINK = INFORME_COLORS.lightPink.slice(1);
const KPI_TONES = [PINK, BROWN, LIGHT_PINK, "977549"];
const CONTENT_WIDTH_TWIPS = 9638; // A4 amb marges de 2 cm
const CONTENT_WIDTH_PX = 600;

const run = (text, options = {}) => new TextRun({ text: String(text ?? ""), font: FONT, size: 20, ...options });

function textParagraphs(text, options = {}) {
  return String(text ?? "")
    .split(/\n{2,}/)
    .map((chunk) => new Paragraph({
      spacing: { after: 160, line: 312, lineRule: LineRuleType.AUTO },
      children: chunk.split("\n").flatMap((line, i) => (i ? [new TextRun({ break: 1 }), run(line, options)] : [run(line, options)])),
    }));
}

const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: "BDBDBD" };
const blackBorder = { style: BorderStyle.SINGLE, size: 10, color: "111111" };

function kpiTable(block, ctx) {
  const width = Math.floor(CONTENT_WIDTH_TWIPS / block.items.length);
  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: block.items.map(() => width),
    rows: [
      new TableRow({
        children: block.items.map((item, i) => {
          const value = ctx.V(item.id, item.value);
          const color = KPI_TONES[((block.offset || 0) + i) % KPI_TONES.length];
          return new TableCell({
            width: { size: width, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: "auto", fill: color },
            verticalAlign: VerticalAlign.CENTER,
            borders: { top: blackBorder, bottom: blackBorder, left: blackBorder, right: blackBorder },
            margins: { top: 140, bottom: 140, left: 80, right: 80 },
            children: [
              new Paragraph({ alignment: AlignmentType.CENTER, children: [run(fmtValue(value, item.fmt), { bold: true, size: 32, color: "FFFFFF" })] }),
              new Paragraph({ alignment: AlignmentType.CENTER, children: [run(item.label, { size: 15, color: "FFFFFF" })] }),
              ...(item.prev !== undefined && item.prev !== null
                ? [new Paragraph({ alignment: AlignmentType.CENTER, children: [run(`1S: ${fmtValue(item.prev, item.fmt)}`, { size: 13, color: "FFFFFF", italics: true })] })]
                : []),
            ],
          });
        }),
      }),
    ],
  });
}

function dataTable(block, rows) {
  const cols = block.head.length;
  const width = Math.floor(CONTENT_WIDTH_TWIPS / cols);
  const cell = (text, { header = false, right = false, shade, bold = false } = {}) => new TableCell({
    width: { size: width, type: WidthType.DXA },
    shading: header ? { type: ShadingType.CLEAR, color: "auto", fill: "1A1A1A" } : shade ? { type: ShadingType.CLEAR, color: "auto", fill: shade } : undefined,
    borders: header
      ? { top: { style: BorderStyle.SINGLE, size: 4, color: "1A1A1A" }, bottom: { style: BorderStyle.SINGLE, size: 4, color: "1A1A1A" }, left: { style: BorderStyle.SINGLE, size: 4, color: "1A1A1A" }, right: { style: BorderStyle.SINGLE, size: 4, color: "1A1A1A" } }
      : { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder },
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ alignment: right ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [run(text, { size: block.compact ? 14 : 17, bold: header || bold, color: header ? "FFFFFF" : "1A1A1A" })] })],
  });
  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: block.head.map(() => width),
    rows: [
      new TableRow({ tableHeader: true, children: block.head.map((text) => cell(text, { header: true })) }),
      ...rows.map((row, r) => new TableRow({
        children: block.head.map((_, c) => cell(row[c] ?? "", {
          right: block.align?.[c] === "r",
          shade: block.totalRow && r === rows.length - 1 ? "EADFD3" : r % 2 ? "F6F3EF" : undefined,
          bold: block.totalRow && r === rows.length - 1,
        })),
      })),
    ],
  });
}

function shadedBox(title, text, { fill = "F0EBE6", left = BROWN } = {}) {
  return new Table({
    width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
    columnWidths: [CONTENT_WIDTH_TWIPS],
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: CONTENT_WIDTH_TWIPS, type: WidthType.DXA },
            shading: { type: ShadingType.CLEAR, color: "auto", fill },
            borders: { top: blackBorder, bottom: blackBorder, right: blackBorder, left: { style: BorderStyle.SINGLE, size: 36, color: left } },
            margins: { top: 140, bottom: 140, left: 200, right: 200 },
            children: [
              ...(title ? [new Paragraph({ spacing: { after: 60 }, children: [run(title, { bold: true })] })] : []),
              ...textParagraphs(text),
            ],
          }),
        ],
      }),
    ],
  });
}

async function chartImage(docNode, blockId) {
  const node = docNode?.querySelector(`[data-block="${CSS.escape(blockId)}"] .ifChartArea`);
  if (!node) return null;
  const dataUrl = await toPng(node, { pixelRatio: 2, backgroundColor: "#ffffff" });
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
  const rect = node.getBoundingClientRect();
  const width = Math.min(CONTENT_WIDTH_PX, rect.width || CONTENT_WIDTH_PX);
  const height = Math.round(((rect.height || 300) / (rect.width || CONTENT_WIDTH_PX)) * width);
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 120, after: 120 },
    children: [new ImageRun({ type: "png", data: bytes, transformation: { width, height } })],
  });
}

async function logoImage() {
  try {
    const response = await fetch("/logo.png");
    const buffer = await response.arrayBuffer();
    return new ImageRun({ type: "png", data: new Uint8Array(buffer), transformation: { width: 96, height: 129 } });
  } catch (error) {
    return null;
  }
}

export async function exportInformeDocx({ chapters, ctx, docNode, reportDate }) {
  const { edits } = ctx;
  const children = [];

  // Portada
  const logo = await logoImage();
  children.push(new Paragraph({ spacing: { before: 1800 } }));
  if (logo) children.push(new Paragraph({ spacing: { after: 600 }, children: [logo] }));
  children.push(new Paragraph({ spacing: { after: 160 }, children: [run("INFORME FINAL", { bold: true, size: 64 })] }));
  children.push(new Paragraph({ spacing: { after: 120 }, children: [run("Barcelona 2026, Capital Mundial de l'Arquitectura", { bold: true, size: 40, color: PINK })] }));
  children.push(new Paragraph({ children: [run("Període febrer–desembre 2026 · Tancament a 31 de desembre de 2026", { color: "555555" })] }));
  children.push(new Paragraph({ spacing: { before: 1600 }, children: [run("Ajuntament de Barcelona · Fundació Mies van der Rohe", { size: 18 })] }));
  children.push(new Paragraph({ children: [run(`Document de treball intern — ${reportDate}`, { size: 18, italics: true })] }));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // Índex
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [run("Índex de continguts", { bold: true, size: 36, color: "1A1A1A" })] }));
  chapters.forEach((chapter) => {
    children.push(new Paragraph({ spacing: { before: 120 }, children: [run(`${chapter.number}. ${chapter.title}`, { bold: true, size: 22 })] }));
    if (chapter.subtitle) children.push(new Paragraph({ indent: { left: 400 }, children: [run(chapter.subtitle, { size: 16, color: "7A7A7A" })] }));
  });

  for (const chapter of chapters) {
    for (const block of chapter.blocks) {
      if (edits.hidden[block.id]) continue;
      switch (block.t) {
        case "h1":
          children.push(new Paragraph({
            heading: HeadingLevel.HEADING_1,
            pageBreakBefore: true,
            spacing: { after: 200 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: PINK, space: 4 } },
            children: [run(`${block.number ? `${block.number}. ` : ""}${block.text}`, { bold: true, size: 36, color: "1A1A1A" })],
          }));
          break;
        case "h2":
          children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 320, after: 120 }, children: [run(block.text, { bold: true, size: 26, color: PINK })] }));
          break;
        case "h3":
          children.push(new Paragraph({ heading: HeadingLevel.HEADING_3, spacing: { before: 280, after: 100 }, children: [run(block.text, { bold: true, size: 22, color: BROWN })] }));
          break;
        case "p":
          children.push(...textParagraphs(edits.texts[block.id] ?? block.text));
          break;
        case "list":
          (edits.texts[block.id] ?? block.items.join("\n")).split("\n").filter(Boolean).forEach((item) => {
            children.push(new Paragraph({ numbering: { reference: "bullets", level: 0 }, spacing: { after: 80 }, children: [run(item)] }));
          });
          break;
        case "kpis":
          children.push(new Paragraph({ spacing: { after: 60 } }));
          children.push(kpiTable(block, ctx));
          children.push(new Paragraph({ spacing: { after: 120 } }));
          break;
        case "table":
          if (block.title) children.push(new Paragraph({ spacing: { before: 160 }, children: [run(block.title, { italics: true, size: 16, color: "6B6B6B" })] }));
          children.push(dataTable(block, resolveTableRows(block, edits)));
          children.push(new Paragraph({ spacing: { after: 120 } }));
          break;
        case "bars":
        case "columns":
        case "donut": {
          const image = await chartImage(docNode, block.id);
          if (image) children.push(image);
          break;
        }
        case "note":
          children.push(new Paragraph({
            spacing: { before: 80, after: 220 },
            indent: { left: 160 },
            border: { left: { style: BorderStyle.SINGLE, size: 18, color: BROWN, space: 8 } },
            children: [run(`Metodologia: ${edits.texts[block.id] ?? block.text}`, { italics: true, size: 15, color: "6B6B6B" })],
          }));
          break;
        case "callout":
          children.push(shadedBox(block.title, edits.texts[block.id] ?? block.text, block.tone === "todo" ? { fill: "FFF6E0", left: "F5B800" } : {}));
          children.push(new Paragraph({ spacing: { after: 120 } }));
          break;
        case "quote":
          children.push(shadedBox(null, `“${block.text}”\n${block.author}${block.role ? `, ${block.role}` : ""}${block.source ? `\nFont: ${block.source}` : ""}`, { left: PINK }));
          children.push(new Paragraph({ spacing: { after: 120 } }));
          break;
        default:
          break;
      }
    }
  }

  const doc = new Document({
    creator: "Gestor CMA",
    title: "Informe final · Barcelona 2026 Capital Mundial de l'Arquitectura",
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    numbering: {
      config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "●", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 500, hanging: 260 } } } }] }],
    },
    sections: [
      {
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } }, titlePage: true },
        headers: {
          default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [run("Barcelona 2026 · Informe final · Document intern", { size: 15, color: "8A8A8A" })] })] }),
          first: new Header({ children: [new Paragraph({})] }),
        },
        footers: {
          default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 15, color: "8A8A8A" })] })] }),
          first: new Footer({ children: [new Paragraph({})] }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Informe_final_Capitalitat_${new Date().toISOString().slice(0, 10)}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
